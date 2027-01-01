//! Takes a bundled, minified script apart into readable files: one for each module where the bundler kept them apart
//! (webpack, Browserify, Turbopack, wrapped modules of esbuild), otherwise pieces of the top level. Nothing is ever run.
use oxc_allocator::Allocator;
use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};
use oxc_codegen::Codegen;
use oxc_parser::{ParseOptions, Parser};
use oxc_span::{GetSpan, SourceType, Span};

/// How much source goes into one piece of a bundle without modules.
const PIECE: usize = 24_000;

pub struct Piece {
    pub path: String,
    pub text: String,
    /// What the file is about: exports, names and addresses found in it.
    pub note: String,
}

fn parse<T>(code: &str, work: impl Fn(&Program) -> T) -> Option<T> {
    let options = ParseOptions { allow_return_outside_function: true, ..ParseOptions::default() };
    for kind in [SourceType::mjs(), SourceType::cjs()] {
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, code, kind).with_options(options).parse();
        if parsed.diagnostics.is_empty() {
            return Some(work(&parsed.program));
        }
    }
    None
}

/// The code with one statement a line, and what is worth knowing about it.
fn readable(code: &str) -> Option<(String, String)> {
    parse(code, |program| {
        let mut hints = Hints::default();
        hints.visit_program(program);
        (Codegen::new().build(program).code, hints.note())
    })
}

#[derive(Default)]
struct Hints {
    exports: Vec<String>,
    names: Vec<String>,
    addresses: Vec<String>,
}
fn add(list: &mut Vec<String>, text: &str, most: usize) {
    if list.len() < most && !list.iter().any(|item| item == text) {
        list.push(text.to_string());
    }
}
impl Hints {
    fn note(&self) -> String {
        [("exports", &self.exports), ("names", &self.names), ("addresses", &self.addresses)]
            .iter()
            .filter(|(_, list)| !list.is_empty())
            .map(|(name, list)| format!("{name}: {}", list.join(", ")))
            .collect::<Vec<_>>()
            .join(" | ")
    }
}
impl<'a> Visit<'a> for Hints {
    fn visit_string_literal(&mut self, item: &StringLiteral<'a>) {
        let Some(text) = item.value.as_str() else { return };
        let address = text.starts_with("https://") || text.starts_with('/') && text[1..].starts_with(|c: char| c.is_ascii_alphanumeric()) && text[1..].contains('/');
        if address && text.len() <= 90 && !text.contains(char::is_whitespace) {
            add(&mut self.addresses, text, 6);
        }
    }
    fn visit_binding_identifier(&mut self, item: &BindingIdentifier<'a>) {
        // Minifiers leave one to three letters; longer ones were kept for a reason.
        if item.name.len() > 4 {
            add(&mut self.names, item.name.as_str(), 8);
        }
    }
    fn visit_call_expression(&mut self, item: &CallExpression<'a>) {
        // n.d(t, { Name: () => x }) is how webpack writes exports.
        if let (Expression::StaticMemberExpression(member), [_, Argument::ObjectExpression(object)]) = (&item.callee, item.arguments.as_slice()) {
            if member.property.name == "d" {
                for property in &object.properties {
                    let key = match property {
                        ObjectPropertyKind::ObjectProperty(item) => &item.key,
                        ObjectPropertyKind::MethodProperty(item) => &item.key,
                        _ => continue,
                    };
                    if let Some(name) = key.static_name() {
                        add(&mut self.exports, &name.as_js_str().display().to_string(), 12);
                    }
                }
            }
        }
        walk::walk_call_expression(self, item);
    }
}

struct Module {
    id: String,
    span: Span,
    /// Written as a method, so it only parses inside an object.
    method: bool,
}
#[derive(Default)]
struct Finder {
    modules: Vec<Module>,
    /// The places the modules were taken from.
    taken: Vec<Span>,
}

fn is_function(expression: &Expression) -> bool {
    match expression.without_parentheses() {
        Expression::FunctionExpression(item) => item.params.items.len() <= 9,
        Expression::ArrowFunctionExpression(item) => item.params.items.len() <= 9,
        _ => false,
    }
}
/// Browserify keeps [function, { names of what it needs }].
fn wrapped<'a, 'b>(expression: &'b Expression<'a>) -> Option<&'b Expression<'a>> {
    if let Expression::ArrayExpression(array) = expression {
        if array.elements.len() == 2 && matches!(array.elements[1], ArrayExpressionElement::ObjectExpression(_)) {
            return array.elements[0].as_expression().filter(|item| is_function(item));
        }
    }
    None
}
fn module_name(name: &str) -> bool {
    !name.is_empty() && (name.bytes().all(|b| b.is_ascii_digit()) || name.contains('/') || name.contains(".js"))
}

impl Finder {
    fn object(&mut self, object: &ObjectExpression, sure: bool) -> bool {
        let mut found = vec![];
        for property in &object.properties {
            let (key, value) = match property {
                ObjectPropertyKind::ObjectProperty(item) => (&item.key, Some(&item.value)),
                ObjectPropertyKind::MethodProperty(item) => (&item.key, None),
                _ => return false,
            };
            let Some(id) = key.static_name().map(|name| name.as_js_str().display().to_string()) else { return false };
            if !sure && !module_name(&id) {
                return false;
            }
            match value {
                None => found.push(Module { id, span: property.span(), method: true }),
                Some(value) => match wrapped(value).or(Some(value).filter(|item| is_function(item))) {
                    Some(inner) => found.push(Module { id, span: inner.span(), method: false }),
                    None => return false,
                },
            }
        }
        self.keep(found, object.span, if sure { 1 } else { 2 })
    }
    fn array(&mut self, array: &ArrayExpression, sure: bool) -> bool {
        // Turbopack: …, id, function, id, function
        let mut pairs = vec![];
        let mut id: Option<String> = None;
        for element in &array.elements {
            match element {
                ArrayExpressionElement::StringLiteral(item) => id = item.value.as_str().map(str::to_string),
                ArrayExpressionElement::NumericLiteral(item) => id = Some(item.value.to_string()),
                other => {
                    if let (Some(item), Some(name)) = (other.as_expression().filter(|item| is_function(item)), id.take()) {
                        pairs.push(Module { id: name, span: item.span(), method: false });
                    }
                }
            }
        }
        if sure && !pairs.is_empty() || pairs.len() >= 2 && pairs.len() * 2 + 2 >= array.elements.len() {
            return self.keep(pairs, array.span, 1);
        }
        // webpack 4: the place in the list is the id.
        let mut found = vec![];
        for (i, element) in array.elements.iter().enumerate() {
            if element.is_elision() {
                continue;
            }
            let Some(item) = element.as_expression().filter(|item| matches!(item.without_parentheses(), Expression::FunctionExpression(_)) && is_function(item)) else { return false };
            found.push(Module { id: i.to_string(), span: item.span(), method: false });
        }
        self.keep(found, array.span, if sure { 1 } else { 3 })
    }
    fn keep(&mut self, found: Vec<Module>, place: Span, least: usize) -> bool {
        if found.len() < least {
            return false;
        }
        self.modules.extend(found);
        self.taken.push(place);
        true
    }
}
impl<'a> Visit<'a> for Finder {
    fn visit_call_expression(&mut self, item: &CallExpression<'a>) {
        // (self.webpackChunk = self.webpackChunk || []).push([[id], { modules }])
        let push = matches!(&item.callee, Expression::StaticMemberExpression(member) if member.property.name == "push");
        if let (true, [Argument::ArrayExpression(chunk)]) = (push, item.arguments.as_slice()) {
            let done = match chunk.elements.as_slice() {
                [ArrayExpressionElement::ArrayExpression(_), ArrayExpressionElement::ObjectExpression(modules), ..] => self.object(modules, true),
                [ArrayExpressionElement::ArrayExpression(_), ArrayExpressionElement::ArrayExpression(modules), ..] => self.array(modules, true),
                _ => self.array(chunk, false),
            };
            if done {
                return;
            }
        }
        walk::walk_call_expression(self, item);
    }
    fn visit_object_expression(&mut self, item: &ObjectExpression<'a>) {
        if !self.object(item, false) {
            walk::walk_object_expression(self, item);
        }
    }
    fn visit_array_expression(&mut self, item: &ArrayExpression<'a>) {
        if !self.array(item, false) {
            walk::walk_array_expression(self, item);
        }
    }
}

/// The statements of the top level, or of the one function that wraps everything.
fn top(program: &Program) -> Vec<(Span, Option<&'static str>)> {
    fn list(statements: &[Statement]) -> Vec<(Span, Option<&'static str>)> {
        let mut found = vec![];
        for statement in statements {
            match statement {
                // Minifiers join hundreds of declarations into one.
                Statement::VariableDeclaration(item) if item.declarations.len() > 1 => {
                    found.extend(item.declarations.iter().map(|part| (part.span, Some(item.kind.as_str()))));
                }
                _ => found.push((statement.span(), None)),
            }
        }
        found
    }
    /// The functions that are called right here, or handed to one that is: (function () { … })(), !function (e) { … }(this, function (t) { … })
    fn bodies<'a, 'b>(expression: &'b Expression<'a>, found: &mut Vec<(u32, &'b [Statement<'a>])>) {
        match expression.without_parentheses() {
            Expression::FunctionExpression(item) => {
                if let Some(body) = &item.body {
                    found.push((item.span.size(), body.statements.as_slice()));
                }
            }
            Expression::ArrowFunctionExpression(item) => {
                if let ArrowFunctionBody::FunctionBody(body) = &item.body {
                    found.push((item.span.size(), body.statements.as_slice()));
                }
            }
            Expression::CallExpression(call) => {
                bodies(&call.callee, found);
                for argument in call.arguments.iter().filter_map(|item| item.as_expression()) {
                    if !matches!(argument, Expression::CallExpression(_)) {
                        bodies(argument, found);
                    }
                }
            }
            // (function () { … }).call(this)
            Expression::StaticMemberExpression(member) => bodies(&member.object, found),
            Expression::UnaryExpression(item) => bodies(&item.argument, found),
            Expression::AssignmentExpression(item) => bodies(&item.right, found),
            _ => {}
        }
    }
    let whole = program.span.size().max(1);
    let mut inside = program.body.as_slice();
    // Wrappers can sit in wrappers.
    for _ in 0..4 {
        let mut found = vec![];
        for statement in inside {
            match statement {
                Statement::ExpressionStatement(item) => bodies(&item.expression, &mut found),
                Statement::VariableDeclaration(item) => item.declarations.iter().filter_map(|part| part.init.as_ref()).for_each(|init| bodies(init, &mut found)),
                _ => {}
            }
        }
        match found.into_iter().find(|(size, body)| size * 10 > whole * 8 && !body.is_empty()) {
            Some((_, body)) => inside = body,
            None => break,
        }
    }
    list(inside)
}

fn file_name(id: &str) -> String {
    let parts: Vec<String> = id
        .split(['/', '\\'])
        .map(|part| part.chars().map(|c| if c.is_ascii_alphanumeric() || "._-@".contains(c) { c } else { '_' }).take(80).collect::<String>())
        .filter(|part| !part.is_empty() && !part.chars().all(|c| c == '.'))
        .collect();
    let path = if parts.is_empty() { "module".to_string() } else { parts.join("/") };
    if path.ends_with(".js") { path } else { format!("{path}.js") }
}

pub fn unpack(code: &str) -> Vec<Piece> {
    let Some((modules, taken, statements)) = parse(code, |program| {
        let mut finder = Finder::default();
        finder.visit_program(program);
        (finder.modules, finder.taken, top(program))
    }) else {
        return vec![];
    };
    let part = |span: Span| &code[span.start as usize..span.end as usize];
    let mut pieces: Vec<Piece> = vec![];
    let covered: usize = taken.iter().map(|span| span.size() as usize).sum();
    if !modules.is_empty() && covered * 2 > code.len() {
        for module in &modules {
            let source = part(module.span);
            let wrapped = if module.method { format!("({{{source}}})") } else { format!("({source})") };
            let (text, note) = readable(&wrapped).unwrap_or_else(|| (source.to_string(), String::new()));
            pieces.push(Piece { path: file_name(&module.id), text, note });
        }
        // What holds the modules together, without them.
        let mut rest = String::new();
        let mut at = 0;
        for span in &taken {
            rest.push_str(&code[at..span.start as usize]);
            rest.push_str("[/* the modules */]");
            at = span.end as usize;
        }
        rest.push_str(&code[at..]);
        if rest.len() > 400 {
            let (text, note) = readable(&rest).unwrap_or_else(|| (rest.clone(), String::new()));
            pieces.push(Piece { path: "_around.js".into(), text, note });
        }
        return pieces;
    }
    let mut group = String::new();
    let mut flush = |group: &mut String| {
        if group.is_empty() {
            return;
        }
        let (text, note) = readable(group).unwrap_or_else(|| (group.clone(), String::new()));
        pieces.push(Piece { path: format!("part-{:03}.js", pieces.len() + 1), text, note });
        group.clear();
    };
    for (span, declared) in statements {
        if !group.is_empty() && group.len() + span.size() as usize > PIECE {
            flush(&mut group);
        }
        match declared {
            Some(kind) => group.push_str(&format!("{kind} {};\n", part(span))),
            None => {
                group.push_str(part(span));
                group.push('\n');
            }
        }
    }
    flush(&mut group);
    pieces
}

// ---- The door to JavaScript: plain memory, so that a fresh instance can be used for every script and thrown away.
#[no_mangle]
pub extern "C" fn room(size: usize) -> *mut u8 {
    let mut bytes = Vec::<u8>::with_capacity(size.max(1));
    let at = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    at
}
/// Gives back the address of: the length of everything after it, then path, text and note of each file, each after its own length.
/// # Safety
/// `at` must come from `room` with this size, and be filled.
#[no_mangle]
pub unsafe extern "C" fn take_apart(at: *mut u8, size: usize) -> *const u8 {
    let bytes = Vec::from_raw_parts(at, size, size.max(1));
    let code = String::from_utf8_lossy(&bytes);
    let mut out = vec![0u8; 4];
    for piece in unpack(&code) {
        for field in [&piece.path, &piece.text, &piece.note] {
            out.extend((field.len() as u32).to_le_bytes());
            out.extend(field.as_bytes());
        }
    }
    let total = (out.len() - 4) as u32;
    out[..4].copy_from_slice(&total.to_le_bytes());
    let start = out.as_ptr();
    std::mem::forget(out);
    start
}

#[cfg(test)]
mod tests {
    use super::*;
    fn paths(code: &str) -> Vec<String> {
        unpack(code).into_iter().map(|piece| piece.path).collect()
    }

    #[test]
    fn webpack_chunks() {
        let code = r#""use strict";(self.webpackChunkshop=self.webpackChunkshop||[]).push([[179],{4371:(e,t,n)=>{n.d(t,{loadItems:()=>r});const r=()=>fetch("/api/items/all")},"./src/cart.js":function(e,t){t.total=1},88(e){e.exports=3}},e=>{e(e.s=4371)}]);"#;
        let found = unpack(code);
        assert_eq!(found.iter().map(|piece| piece.path.as_str()).collect::<Vec<_>>(), ["4371.js", "src/cart.js", "88.js"]);
        assert!(found[0].note.contains("exports: loadItems") && found[0].note.contains("/api/items/all"), "{}", found[0].note);
        assert!(found[0].text.lines().count() > 2);
    }
    #[test]
    fn main_files_and_other_bundlers() {
        assert_eq!(paths(r#"(()=>{var e={12:(e,t)=>{t.a="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},13:(e,t)=>{t.b="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}},t={};t(12)})();"#), ["12.js", "13.js"]);
        assert_eq!(paths(r#"!function(e){e[0]()}([function(e,t){t.a=1111111111},,function(e,t){t.b=2222222222},function(e,t){t.c=33333333}]);"#), ["0.js", "2.js", "3.js"]);
        assert_eq!(paths(r#"(function(){return 1})()({1:[function(require,module,exports){module.exports="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},{}],2:[function(require,module,exports){require("./a");exports.x="bbbbbbbbbbbbbb"},{"./a":1}]},{},[2]);"#), ["1.js", "2.js"]);
        assert_eq!(paths(r#"(globalThis.TURBOPACK||=[]).push(["static/chunks/a.js",101,e=>{e.s(1,"aaaaaaaaaaaaaaaaa")},102,(e,t)=>{t.exports="bbbbbbbbbbb"}]);"#), ["101.js", "102.js"]);
    }
    #[test]
    fn a_flat_bundle_is_cut_at_its_top_level() {
        let one = format!("function f0(){{return \"{}\"}}", "x".repeat(9000));
        let code = format!("(function(){{var a=1,b=\"{}\",c=3;{}{}{}return a}})();", "y".repeat(20000), one, one.replace("f0", "f1"), one.replace("f0", "loadCart"));
        let found = unpack(&code);
        assert!(found.len() >= 2, "{}", found.len());
        assert!(found.last().unwrap().note.contains("loadCart"));
        assert!(found[0].text.starts_with("var a = 1;"));
    }
    #[test]
    fn ordinary_objects_stay_whole_and_broken_code_gives_nothing() {
        assert_eq!(paths("const api={load(){return 1},save(){return 2},drop(){return 3}};api.load();"), ["part-001.js"]);
        assert!(unpack("var a = {{{").is_empty());
        assert!(unpack("import a from './a.js'; export default a;").len() == 1);
        assert_eq!(file_name("../../etc/pass wd"), "etc/pass_wd.js");
    }
    #[test]
    fn deep_nesting() {
        assert!(!unpack(&format!("var a={}1;", "b?c:".repeat(300))).is_empty());
    }
}
