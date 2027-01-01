use crate::{parse::Word, File};
use regex::{Regex, RegexBuilder};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write;

type Map = BTreeMap<String, File>;
type Out = Result<(String, bool), String>;
const HELP: &str = "Available: ls, tree, find, cat, head, tail, sed, grep, wc, sort, uniq, cut, tr, pretty, echo";

/// The largest character boundary at or below `at`.
pub fn floor(text: &str, at: usize) -> usize {
    let mut at = at.min(text.len());
    while !text.is_char_boundary(at) {
        at -= 1;
    }
    at
}

/// `*` and `?` as in a file name; `*` also crosses folders only when `deep`.
fn glob(pattern: &str, deep: bool) -> Regex {
    let mut source = String::from("^");
    for c in pattern.chars() {
        match c {
            '*' => source.push_str(if deep { ".*" } else { "[^/]*" }),
            '?' => source.push_str("[^/]"),
            _ => source.push_str(&regex::escape(&c.to_string())),
        }
    }
    source.push('$');
    Regex::new(&source).expect("escaped")
}

fn absolute(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => { parts.pop(); }
            _ => parts.push(part),
        }
    }
    format!("/{}", parts.join("/"))
}

fn is_dir(map: &Map, path: &str) -> bool {
    path == "/" || {
        let below = format!("{path}/");
        map.range(below.clone()..).next().is_some_and(|(name, _)| name.starts_with(&below))
    }
}

fn below<'a>(map: &'a Map, dir: &str) -> impl Iterator<Item = (&'a String, &'a File)> {
    let prefix = if dir == "/" { "/".to_owned() } else { format!("{dir}/") };
    let start = prefix.clone();
    map.range(start..).take_while(move |(name, _)| name.starts_with(&prefix))
}

struct Args {
    flags: Vec<(String, Option<String>)>,
    rest: Vec<Word>,
}
impl Args {
    /// `valued` lists short flags that take a value.
    fn new(words: &[Word], valued: &str) -> Args {
        let mut flags = Vec::new();
        let mut rest = Vec::new();
        let mut i = 0;
        while i < words.len() {
            let word = &words[i];
            i += 1;
            if word.text == "--" {
                rest.extend(words[i..].iter().cloned());
                break;
            }
            if let Some(long) = word.text.strip_prefix("--") {
                let (name, value) = long.split_once('=').map_or((long, None), |(a, b)| (a, Some(b.to_owned())));
                flags.push((name.to_owned(), value));
            } else if word.text.len() > 1 && word.text.starts_with('-') {
                let body = &word.text[1..];
                if body.chars().all(|c| c.is_ascii_digit()) {
                    flags.push(("n".into(), Some(body.into())));
                    continue;
                }
                for (at, c) in body.char_indices() {
                    if valued.contains(c) {
                        let joined = &body[at + c.len_utf8()..];
                        let value = if joined.is_empty() { i += 1; words.get(i - 1).map(|w| w.text.clone()) } else { Some(joined.to_owned()) };
                        flags.push((c.to_string(), value));
                        break;
                    }
                    flags.push((c.to_string(), None));
                }
            } else {
                rest.push(word.clone());
            }
        }
        Args { flags, rest }
    }
    fn has(&self, name: &str) -> bool {
        self.flags.iter().any(|(flag, _)| flag == name)
    }
    fn value(&self, name: &str) -> Option<&str> {
        self.flags.iter().rev().find(|(flag, _)| flag == name).and_then(|(_, value)| value.as_deref())
    }
    fn number(&self, name: &str) -> Result<Option<usize>, String> {
        self.value(name).map(|v| v.trim_start_matches('+').parse().map_err(|_| format!("Expected a number, got {v}"))).transpose()
    }
}

/// Files named by the arguments, or the piped text. Problems go to `notes`.
fn inputs<'a>(map: &'a Map, words: &[Word], piped: &'a Option<String>, recursive: bool, notes: &mut String) -> Vec<(String, &'a str)> {
    if words.is_empty() {
        if let Some(text) = piped {
            return vec![(String::new(), text)];
        }
        if !recursive {
            notes.push_str("Name a file to read.\n");
            return vec![];
        }
    }
    let everything = [Word { text: "/".into(), quoted: true }];
    let mut found = Vec::new();
    for word in if words.is_empty() { &everything[..] } else { words } {
        if word.text == "-" {
            if let Some(text) = piped {
                found.push((String::new(), text.as_str()));
            }
            continue;
        }
        let path = absolute(&word.text);
        let wild = !word.quoted && path.contains(['*', '?']);
        let named: Vec<String> = if wild {
            let deep = path.contains("**");
            let pattern = glob(&path.replace("**/", "**").replace("**", "*"), deep);
            let mut names: BTreeSet<String> = map.keys().filter(|name| pattern.is_match(name)).cloned().collect();
            if recursive {
                for name in map.keys() {
                    for (at, _) in name.match_indices('/').skip(1) {
                        if pattern.is_match(&name[..at]) { names.insert(name.clone()); }
                    }
                }
            }
            names.into_iter().collect()
        } else {
            vec![path.clone()]
        };
        if named.is_empty() {
            let _ = writeln!(notes, "{}: No such file or directory", word.text);
        }
        for name in named {
            match map.get(&name) {
                Some(File::Text(text)) => found.push((name, text)),
                Some(File::Binary(size)) => { if !recursive { let _ = writeln!(notes, "{name}: binary file, {size} bytes"); } }
                None if is_dir(map, &name) => {
                    if recursive {
                        found.extend(below(map, &name).filter_map(|(name, file)| match file { File::Text(text) => Some((name.clone(), text.as_str())), _ => None }));
                    } else {
                        let _ = writeln!(notes, "{name}: Is a directory");
                    }
                }
                None => { let _ = writeln!(notes, "{name}: No such file or directory"); }
            }
        }
    }
    found
}

pub fn command(map: &Map, words: &[Word], piped: Option<String>) -> Out {
    let name = words[0].text.as_str();
    let args = &words[1..];
    let mut notes = String::new();
    let joined = |list: Vec<(String, &str)>| list.iter().map(|(_, text)| text.trim_end_matches('\n')).collect::<Vec<_>>().join("\n");
    let done = |mut notes: String, text: String| { let ok = notes.is_empty(); notes.push_str(&text); Ok((notes, ok)) };
    match name {
        "cd" | "true" => Ok((String::new(), true)),
        "pwd" => Ok(("/".into(), true)),
        "echo" => Ok((args.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" "), true)),
        "ls" | "tree" | "du" => list(map, name, &Args::new(args, "L")),
        "find" => find(map, args),
        "grep" | "egrep" | "fgrep" | "rg" => grep(map, name, args, piped),
        "cat" => {
            let args = Args::new(args, "");
            let text = joined(inputs(map, &args.rest, &piped, false, &mut notes));
            done(notes, if args.has("n") { text.lines().enumerate().map(|(i, line)| format!("{:>6}\t{line}", i + 1)).collect::<Vec<_>>().join("\n") } else { text })
        }
        "head" | "tail" => {
            let args = Args::new(args, "nc");
            let list = inputs(map, &args.rest, &piped, false, &mut notes);
            let many = list.len() > 1;
            let mut out = Vec::new();
            for (path, text) in list {
                let part = if let Some(count) = args.number("c")? {
                    if name == "head" { text[..floor(text, count)].to_owned() } else { text[floor(text, text.len().saturating_sub(count))..].to_owned() }
                } else {
                    let count = args.number("n")?.unwrap_or(10);
                    let lines: Vec<_> = text.lines().collect();
                    if name == "head" { lines[..count.min(lines.len())].join("\n") }
                    else if args.value("n").is_some_and(|v| v.starts_with('+')) { lines[count.saturating_sub(1).min(lines.len())..].join("\n") }
                    else { lines[lines.len().saturating_sub(count)..].join("\n") }
                };
                out.push(if many { format!("==> {path} <==\n{part}") } else { part });
            }
            done(notes, out.join("\n"))
        }
        "wc" => {
            let args = Args::new(args, "");
            let list = inputs(map, &args.rest, &piped, false, &mut notes);
            let all = args.flags.is_empty();
            let rows = list.iter().map(|(path, text)| {
                let mut parts = Vec::new();
                if all || args.has("l") { parts.push(text.lines().count()) }
                if all || args.has("w") { parts.push(text.split_whitespace().count()) }
                if all || args.has("c") || args.has("m") { parts.push(text.len()) }
                format!("{} {path}", parts.iter().map(usize::to_string).collect::<Vec<_>>().join(" ")).trim_end().to_owned()
            }).collect::<Vec<_>>().join("\n");
            done(notes, rows)
        }
        "sort" => {
            let args = Args::new(args, "kt");
            let text = joined(inputs(map, &args.rest, &piped, false, &mut notes));
            let mut lines: Vec<_> = text.lines().collect();
            let key = args.value("k").and_then(|k| k.split([',', '.', 'n', 'r']).next()?.parse::<usize>().ok());
            let numeric = args.has("n") || args.value("k").is_some_and(|k| k.contains('n'));
            let field = |line: &str| -> String { match (key, args.value("t")) {
                (Some(k), Some(t)) => line.split(t).nth(k - 1).unwrap_or("").to_owned(),
                (Some(k), None) => line.split_whitespace().nth(k.saturating_sub(1)).unwrap_or("").to_owned(),
                _ => line.to_owned() } };
            let number = |line: &str| { let f = field(line); let f = f.trim_start(); let end = f.find(|c: char| !c.is_ascii_digit() && c != '.' && c != '-').unwrap_or(f.len()); f[..end].parse::<f64>().unwrap_or(0.0) };
            if numeric { lines.sort_by(|a, b| number(a).total_cmp(&number(b)).then_with(|| a.cmp(b))) } else { lines.sort_by_cached_key(|line| (field(line), line.to_string())) }
            if args.has("r") || args.value("k").is_some_and(|k| k.contains('r')) { lines.reverse() }
            if args.has("u") { lines.dedup() }
            done(notes, lines.join("\n"))
        }
        "uniq" => {
            let args = Args::new(args, "");
            let text = joined(inputs(map, &args.rest, &piped, false, &mut notes));
            let mut groups: Vec<(usize, &str)> = Vec::new();
            for line in text.lines() {
                match groups.last_mut() { Some((count, last)) if *last == line => *count += 1, _ => groups.push((1, line)) }
            }
            let rows = groups.iter().filter(|(count, _)| !args.has("d") || *count > 1)
                .map(|(count, line)| if args.has("c") { format!("{count:>7} {line}") } else { line.to_string() }).collect::<Vec<_>>().join("\n");
            done(notes, rows)
        }
        "cut" => {
            let args = Args::new(args, "dfc");
            let text = joined(inputs(map, &args.rest, &piped, false, &mut notes));
            let spec = args.value("f").or(args.value("c")).ok_or("cut needs -f or -c")?;
            let ranges = spec.split(',').map(|part| {
                let (a, b) = part.split_once('-').map_or((part, part), |x| x);
                let number = |v: &str, empty: usize| if v.is_empty() { Ok(empty) } else { v.parse::<usize>().map_err(|_| format!("Bad range {part}")) };
                Ok((number(a, 1)?, number(b, usize::MAX)?))
            }).collect::<Result<Vec<_>, String>>()?;
            let wanted = |i: usize| ranges.iter().any(|(a, b)| i + 1 >= *a && i < *b);
            let by = args.value("d").unwrap_or("\t");
            done(notes, text.lines().map(|line| if args.has("c") { line.chars().enumerate().filter(|(i, _)| wanted(*i)).map(|(_, c)| c).collect() }
                else { line.split(by).enumerate().filter(|(i, _)| wanted(*i)).map(|(_, part)| part).collect::<Vec<_>>().join(by) }).collect::<Vec<String>>().join("\n"))
        }
        "tr" => {
            let args = Args::new(args, "");
            let text = piped.unwrap_or_default();
            let set = |word: Option<&Word>| -> Vec<char> {
                let source: Vec<char> = word.map(|w| w.text.replace("\\n", "\n").replace("\\t", "\t")).unwrap_or_default().chars().collect();
                let mut out = Vec::new();
                let mut i = 0;
                while i < source.len() {
                    if i + 2 < source.len() && source[i + 1] == '-' { out.extend(source[i]..=source[i + 2]); i += 3 } else { out.push(source[i]); i += 1 }
                }
                out
            };
            let from = set(args.rest.first());
            let to = set(args.rest.get(1));
            Ok((text.chars().filter_map(|c| match from.iter().position(|f| *f == c) {
                None => Some(c), Some(_) if args.has("d") => None,
                Some(at) => to.get(at).or(to.last()).copied().or(Some(c)),
            }).collect(), true))
        }
        "sed" => sed(map, args, piped),
        "pretty" => {
            let text = joined(inputs(map, args, &piped, false, &mut notes));
            done(notes, pretty(&text))
        }
        _ => Err(format!("{name} is not available. {HELP}")),
    }
}

fn list(map: &Map, name: &str, args: &Args) -> Out {
    let deep = name == "tree" || args.has("R");
    let depth = args.number("L")?.unwrap_or(if deep { 6 } else { 1 });
    let root = [Word { text: "/".into(), quoted: true }];
    let mut out = String::new();
    let mut ok = true;
    for word in if args.rest.is_empty() { &root[..] } else { &args.rest[..] } {
        let path = absolute(&word.text);
        let size = |file: &File| match file { File::Text(text) => text.len(), File::Binary(size) => *size };
        if let Some(file) = map.get(&path) { let _ = writeln!(out, "{:>9} {path}", size(file)); continue; }
        if !is_dir(map, &path) { let _ = writeln!(out, "{}: No such file or directory", word.text); ok = false; continue; }
        if args.rest.len() > 1 { let _ = writeln!(out, "{path}:"); }
        let skip = if path == "/" { 1 } else { path.len() + 1 };
        // Every shown entry with its total size and number of files.
        let mut rows: BTreeMap<String, (usize, usize)> = BTreeMap::new();
        for (name, file) in below(map, &path) {
            let inner = &name[skip..];
            let parts: Vec<_> = inner.split('/').collect();
            for level in 1..=depth.min(parts.len()) {
                let mut row = parts[..level].join("/");
                if level < parts.len() { row.push('/') }
                let entry = rows.entry(row).or_default();
                entry.0 += size(file);
                entry.1 += 1;
            }
        }
        for (row, (bytes, files)) in rows {
            let _ = writeln!(out, "{bytes:>9} {row}{}", if row.ends_with('/') { format!(" ({files} files)") } else { String::new() });
        }
    }
    Ok((out.trim_end().to_owned(), ok))
}

fn find(map: &Map, words: &[Word]) -> Out {
    let split = words.iter().position(|w| w.text.starts_with('-') && !w.quoted).unwrap_or(words.len());
    let mut any: Vec<Vec<(bool, Box<dyn Fn(&str, usize) -> bool>)>> = vec![vec![]];
    let mut negate = false;
    let mut rest = words[split..].iter();
    while let Some(word) = rest.next() {
        let mut value = || rest.next().map(|w| w.text.clone()).ok_or(format!("{} needs a value", word.text));
        let test: Box<dyn Fn(&str, usize) -> bool> = match word.text.as_str() {
            "-o" | "-or" => { any.push(vec![]); continue }
            "-not" | "!" => { negate = true; continue }
            "(" | ")" | "-a" | "-print" => continue,
            "-maxdepth" => { value()?; continue }
            "-type" => { let kind = value()?; if kind == "d" { return Err("find lists files only. Use tree for folders.".into()) } continue }
            "-name" | "-iname" => { let fold = word.text == "-iname"; let text = value()?; let pattern = glob(&if fold { text.to_lowercase() } else { text }, false);
                Box::new(move |path, _| { let base = path.rsplit('/').next().unwrap(); pattern.is_match(&if fold { base.to_lowercase() } else { base.to_owned() }) }) }
            "-path" => { let pattern = glob(&value()?, true); Box::new(move |path, _| pattern.is_match(path)) }
            "-size" => { let text = value()?; let more = text.starts_with('+'); let digits: String = text.chars().filter(char::is_ascii_digit).collect();
                let unit = match text.chars().last() { Some('k') => 1024, Some('M') => 1 << 20, Some('c') => 1, _ => 512 };
                let limit = digits.parse::<usize>().unwrap_or(0) * unit; Box::new(move |_, size| if more { size > limit } else { size <= limit }) }
            other => return Err(format!("find does not know {other}")),
        };
        any.last_mut().unwrap().push((std::mem::take(&mut negate), test));
    }
    let roots: Vec<String> = if split == 0 { vec!["/".into()] } else { words[..split].iter().map(|w| absolute(&w.text)).collect() };
    let hits: Vec<&str> = roots.iter().flat_map(|root| map.get_key_value(root).into_iter().chain(below(map, root))).filter(|(name, file)| {
        let size = match file { File::Text(text) => text.len(), File::Binary(size) => *size };
        any.iter().any(|all| all.iter().all(|(not, test)| test(name, size) != *not))
    }).map(|(name, _)| name.as_str()).collect();
    Ok((hits.join("\n"), true))
}

fn grep(map: &Map, name: &str, words: &[Word], piped: Option<String>) -> Out {
    let mut args = Args::new(words, "eABCmg");
    let source = match args.value("e") { Some(pattern) => pattern.to_owned(), None if args.rest.is_empty() => return Err("grep needs a pattern".into()), None => args.rest.remove(0).text };
    let literal = args.has("F") || name == "fgrep";
    // Basic syntax writes alternatives and groups with a backslash.
    let extended = args.has("E") || args.has("P") || name != "grep";
    let plain = if extended { source.clone() } else { source.replace("\\|", "|") };
    let build = |text: &str| RegexBuilder::new(text).case_insensitive(args.has("i")).size_limit(8 << 20).build();
    let wrap = |text: String| if args.has("w") { format!(r"\b(?:{text})\b") } else { text };
    // A pattern like "foo(" is plain text to a person: fall back to that.
    let regex = if literal { build(&wrap(regex::escape(&source))) } else { build(&wrap(plain)).or_else(|_| build(&wrap(regex::escape(&source)))) }.map_err(|e| e.to_string())?;
    let recursive = args.has("r") || args.has("R") || name == "rg" && piped.is_none();
    let include: Vec<Regex> = args.flags.iter().filter(|(flag, _)| flag == "include" || flag == "g").filter_map(|(_, v)| v.as_ref()).map(|v| glob(v, false)).collect();
    let exclude: Vec<Regex> = args.flags.iter().filter(|(flag, _)| flag == "exclude").filter_map(|(_, v)| v.as_ref()).map(|v| glob(v, false)).collect();
    let mut notes = String::new();
    let mut list = inputs(map, &args.rest, &piped, recursive, &mut notes);
    list.retain(|(path, _)| { let base = path.rsplit('/').next().unwrap_or(""); (include.is_empty() || include.iter().any(|p| p.is_match(base))) && !exclude.iter().any(|p| p.is_match(base)) });
    let named = (list.len() > 1 || recursive) && !args.has("h");
    let both = args.number("C")?.unwrap_or(0);
    let (above, under) = (args.number("B")?.unwrap_or(both), args.number("A")?.unwrap_or(both));
    let most = args.number("m")?.unwrap_or(usize::MAX);
    let numbers = args.has("n") || name == "rg";
    let mut out = String::new();
    let mut hits = 0;
    for (path, text) in &list {
        let label = if named && !path.is_empty() { format!("{path}:") } else { String::new() };
        if args.has("l") { if regex.is_match(text) { hits += 1; let _ = writeln!(out, "{path}"); } continue; }
        let mut count = 0;
        let context = above + under > 0;
        let lines: Vec<&str> = if context { text.lines().collect() } else { vec![] };
        let mut shown = 0; // Lines already printed, for overlapping context.
        for (i, line) in text.lines().enumerate() {
            if count >= most || out.len() > super::MAX_OUTPUT * 2 { break }
            if regex.is_match(line) == args.has("v") { continue }
            count += 1;
            if args.has("c") { continue }
            let at = |n: usize, mark: char| if numbers { format!("{}{mark}", n + 1) } else { String::new() };
            if args.has("o") {
                for found in regex.find_iter(line).take(500) { let _ = writeln!(out, "{label}{}{}", at(i, ':'), found.as_str()); }
            } else if context {
                let from = i.saturating_sub(above).max(shown);
                if from > shown && shown > 0 { out.push_str("--\n") }
                for n in from..=(i + under).min(lines.len() - 1) { let _ = writeln!(out, "{label}{}{}", at(n, if n == i { ':' } else { '-' }), around(lines[n], &regex)); }
                shown = shown.max((i + under + 1).min(lines.len()));
            } else { let _ = writeln!(out, "{label}{}{}", at(i, ':'), around(line, &regex)); }
        }
        hits += count;
        if args.has("c") { let _ = writeln!(out, "{label}{count}"); }
    }
    notes.push_str(out.trim_end_matches('\n'));
    Ok((notes, hits > 0))
}

/// Minified files have lines of a megabyte: show the part around the match.
fn around(line: &str, regex: &Regex) -> String {
    if line.len() <= 400 { return line.to_owned() }
    let found = regex.find(line).map_or(0..0, |m| m.range());
    let from = floor(line, found.start.saturating_sub(150));
    let to = floor(line, (found.end.min(found.start + 300)) + 150);
    let more = regex.find_iter(line).take(1000).count().saturating_sub(1);
    format!("{}{}{}{}", if from > 0 { "…" } else { "" }, &line[from..to], if to < line.len() { "…" } else { "" },
        if more > 0 { format!(" [+{more} more on this line; use grep -o or pretty]") } else { String::new() })
}

fn sed(map: &Map, words: &[Word], piped: Option<String>) -> Out {
    let mut args = Args::new(words, "e");
    if args.has("i") { return Err("This shell only reads. Use edit_file to change files.".into()) }
    let program = match args.value("e") { Some(text) => text.to_owned(), None if args.rest.is_empty() => return Err("sed needs a program".into()), None => args.rest.remove(0).text };
    let mut notes = String::new();
    let text = inputs(map, &args.rest, &piped, false, &mut notes).iter().map(|(_, text)| *text).collect::<Vec<_>>().join("\n");
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    let quiet = args.has("n");
    for part in split_program(&program) {
        let part = part.trim();
        if let Some(body) = part.strip_prefix('s').filter(|body| body.starts_with(|c: char| c.is_ascii_punctuation())) {
            let by = body.chars().next().unwrap();
            let mut pieces = vec![String::new()];
            let mut chars = body[by.len_utf8()..].chars();
            while let Some(c) = chars.next() {
                if c == '\\' { let next = chars.next().unwrap_or('\\'); if next != by { pieces.last_mut().unwrap().push('\\') } pieces.last_mut().unwrap().push(next) }
                else if c == by { pieces.push(String::new()) } else { pieces.last_mut().unwrap().push(c) }
            }
            if pieces.len() < 2 { return Err(format!("Cannot read {part}")) }
            let flags = pieces.get(2).cloned().unwrap_or_default();
            let regex = RegexBuilder::new(&pieces[0]).case_insensitive(flags.contains(['i', 'I'])).build().map_err(|e| e.to_string())?;
            // \1 and & in sed are ${1} and ${0} here.
            let mut to = String::new();
            let mut chars = pieces[1].chars();
            while let Some(c) = chars.next() {
                match c { '$' => to.push_str("$$"), '&' => to.push_str("${0}"),
                    '\\' => match chars.next() { Some(d) if d.is_ascii_digit() => { let _ = write!(to, "${{{d}}}"); } Some('n') => to.push('\n'), Some(d) => to.push(d), None => {} },
                    _ => to.push(c) }
            }
            for line in &mut lines { *line = if flags.contains('g') { regex.replace_all(line, to.as_str()) } else { regex.replace(line, to.as_str()) }.into_owned(); }
            continue;
        }
        let (range, action) = part.split_at(part.len().saturating_sub(1));
        let (a, b) = range.split_once(',').unwrap_or((range, range));
        let line = |v: &str| if v == "$" { Ok(lines.len()) } else { v.trim().parse::<usize>().map_err(|_| format!("sed supports line ranges with p or d, and s///. Cannot read {part}")) };
        let (from, to) = (line(a)?, line(b)?);
        let inside = |i: usize| i + 1 >= from && i < to;
        match action {
            "p" if quiet => return finish(notes, lines.iter().enumerate().filter(|(i, _)| inside(*i)).map(|(_, l)| l.as_str()).collect::<Vec<_>>().join("\n")),
            "d" => lines = lines.iter().enumerate().filter(|(i, _)| !inside(*i)).map(|(_, l)| l.clone()).collect(),
            _ => return Err(format!("sed supports -n with p, d and s///. Cannot read {part}")),
        }
    }
    finish(notes, if quiet { String::new() } else { lines.join("\n") })
}
fn finish(mut notes: String, text: String) -> Out { let ok = notes.is_empty(); notes.push_str(&text); Ok((notes, ok)) }

/// `;` separates commands, except inside s///.
fn split_program(program: &str) -> Vec<&str> {
    if program.trim_start().starts_with('s') { vec![program] } else { program.split(';').filter(|p| !p.trim().is_empty()).collect() }
}

/// Breaks minified JavaScript or CSS into lines, leaving strings alone.
fn pretty(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 5 / 4);
    let mut depth = 0usize;
    let mut round = 0usize;
    let mut quote: Option<char> = None;
    let mut fresh = true;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if let Some(q) = quote {
            out.push(c);
            if c == '\\' { if let Some(next) = chars.next() { out.push(next) } }
            else if c == q || c == '\n' && q != '`' { quote = None }
            continue;
        }
        if fresh && c.is_whitespace() { continue }
        if c == '}' { depth = depth.saturating_sub(1); if !fresh { out.push('\n') } fresh = true }
        if c == '\n' { out.push('\n'); fresh = true; continue }
        if fresh { out.extend(std::iter::repeat("  ").take(depth.min(20))); fresh = false }
        out.push(c);
        match c {
            '"' | '\'' | '`' => quote = Some(c),
            '(' => round += 1,
            ')' => round = round.saturating_sub(1),
            '{' => { depth += 1; round = 0; out.push('\n'); fresh = true }
            ';' if round == 0 => { out.push('\n'); fresh = true }
            '}' if !matches!(chars.peek(), Some(';' | ',' | ')' | '.')) => { out.push('\n'); fresh = true }
            _ => {}
        }
    }
    out.trim_end().to_owned()
}
