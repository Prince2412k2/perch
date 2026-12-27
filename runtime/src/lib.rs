//! A small read-only shell over files held in memory: the cloned site and the user's own mods.
//! Files are handed over once; a search over megabytes of minified code then stays in native code.
mod parse;
mod tools;

use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;

pub(crate) enum File {
    Text(String),
    Binary(usize),
}

#[wasm_bindgen]
#[derive(Default)]
pub struct Files {
    map: BTreeMap<String, File>,
}

const MAX_OUTPUT: usize = 60_000;

#[wasm_bindgen]
impl Files {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Files {
        Files::default()
    }
    pub fn put(&mut self, path: String, text: String) {
        self.map.insert(path, File::Text(text));
    }
    /// Images and fonts: listed with their size, not readable as text.
    pub fn put_binary(&mut self, path: String, size: usize) {
        self.map.insert(path, File::Binary(size));
    }
    /// Removes a file, or everything below a folder.
    pub fn remove(&mut self, path: &str) {
        let below = format!("{}/", path.trim_end_matches('/'));
        self.map.retain(|name, _| name != path && !name.starts_with(&below));
    }
    pub fn run(&self, script: &str) -> Result<String, String> {
        self.execute(script, None)
    }
}

impl Files {
    fn execute(&self, script: &str, input: Option<&str>) -> Result<String, String> {
        let mut out = String::new();
        for chain in parse::script(script)? {
            let mut text = input.map(str::to_owned);
            let mut ok = true;
            for words in &chain.stages {
                let (result, success) = tools::command(&self.map, words, text.take())?;
                text = Some(result);
                ok = success;
            }
            let text = text.unwrap_or_default();
            if !out.is_empty() && !out.ends_with('\n') && !text.is_empty() {
                out.push('\n');
            }
            out.push_str(&text);
            if chain.stop_on_failure && !ok {
                break;
            }
        }
        if out.len() > MAX_OUTPUT {
            let cut = tools::floor(&out, MAX_OUTPUT);
            out.truncate(cut);
            out.push_str("\n[Output cut. Narrow it with grep, head or sed -n.]");
        }
        Ok(out)
    }
}

/// A pipeline over one text, for scripts.
#[wasm_bindgen]
pub fn run(script: &str, input: &str) -> Result<String, String> {
    Files::default().execute(script, Some(input))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site() -> Files {
        let mut files = Files::new();
        files.put("/site/index.html".into(), "<h1>Shop</h1>\n<p class=\"price\">3</p>".into());
        files.put("/site/js/app.js".into(), format!("{}fetch('/api/items');{}", "x();".repeat(500), "y();".repeat(500)));
        files.put("/site/css/a.css".into(), ".a{color:red}\n.b{color:blue}\n.A{top:0}".into());
        files.put_binary("/site/img/logo.png".into(), 2048);
        files
    }

    #[test]
    fn pipelines_over_text() {
        let input = "β2\nignore\nβ1\nβ1";
        assert_eq!(run("grep β | sort -u | tail -n 1", input).unwrap(), "β2");
        assert_eq!(run("grep absent | wc -l", input).unwrap(), "0");
        assert_eq!(run("sort | uniq -c | sort -rn | head -1", input).unwrap(), "      2 β1");
        assert_eq!(run("cut -d, -f2,3 | tr a-z A-Z", "a,b,c\nd,e,f").unwrap(), "B,C\nE,F");
    }

    #[test]
    fn searches_files() {
        let files = site();
        assert_eq!(files.run("grep -rn 'color:red' /site").unwrap(), "/site/css/a.css:1:.a{color:red}");
        assert_eq!(files.run("grep -rl color /site --include='*.css'").unwrap(), "/site/css/a.css");
        assert_eq!(files.run("grep -ci '\\.a' /site/css/a.css").unwrap(), "2");
        assert_eq!(files.run("find /site -name '*.js' -o -name '*.css'").unwrap(), "/site/css/a.css\n/site/js/app.js");
        assert_eq!(files.run("sed -n '2,3p' /site/css/*.css").unwrap(), ".b{color:blue}\n.A{top:0}");
        assert_eq!(files.run("cat /site/css/a.css | sed 's/red/green/' | head -1").unwrap(), ".a{color:green}");
        assert!(files.run("ls /site").unwrap().contains("img/"));
        assert!(files.run("cat /site/img/logo.png").unwrap().contains("binary"));
        assert!(files.run("cat /nope").unwrap().contains("No such file"));
        assert_eq!(files.run("grep -A1 'a{' /site/css/a.css").unwrap(), ".a{color:red}\n.b{color:blue}");
    }

    #[test]
    fn long_lines_are_shown_around_the_match() {
        let found = site().run("grep -r \"/api/\" /site 2>/dev/null").unwrap();
        assert!(found.contains("fetch('/api/items')") && found.len() < 500, "{found}");
        assert_eq!(site().run("grep -oE \"/api/[a-z]+\" /site/js/app.js").unwrap(), "/api/items");
        let lines = site().run("pretty /site/js/app.js | grep -n api").unwrap();
        assert_eq!(lines, "501:fetch('/api/items');");
    }

    #[test]
    fn rejects_what_it_cannot_do() {
        assert!(run("cat | curl example.com", "").is_err());
        assert!(site().run("echo x > /site/a").is_err());
        assert!(site().run("grep 'open").is_err());
        assert_eq!(site().run("cat /nope && echo yes").unwrap().contains("yes"), false);
        assert!(site().run("ls /site ; echo yes").unwrap().ends_with("yes"));
    }
}
