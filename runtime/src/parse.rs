/// Commands joined by `|`, ended by `;`, a new line or `&&`.
pub struct Chain {
    pub stages: Vec<Vec<Word>>,
    pub stop_on_failure: bool,
}
#[derive(Clone)]
pub struct Word {
    pub text: String,
    /// Quoted words are never expanded as file patterns.
    pub quoted: bool,
}

pub fn script(source: &str) -> Result<Vec<Chain>, String> {
    let mut chains = Vec::new();
    let mut stages: Vec<Vec<Word>> = Vec::new();
    let mut words: Vec<Word> = Vec::new();
    let mut word: Option<Word> = None;
    let mut chars = source.trim().replace("\\\n", " ").chars().collect::<Vec<_>>().into_iter().peekable();
    let end_word = |word: &mut Option<Word>, words: &mut Vec<Word>| {
        if let Some(done) = word.take() {
            // Errors are part of the output here, so silencing them needs nothing.
            if done.quoted || !matches!(done.text.as_str(), "2>/dev/null" | "2>&1") {
                words.push(done);
            }
        }
    };
    while let Some(c) = chars.next() {
        match c {
            '\'' | '"' => {
                let item = word.get_or_insert(Word { text: String::new(), quoted: true });
                item.quoted = true;
                loop {
                    match chars.next() {
                        None => return Err(format!("Unclosed {c} quote")),
                        Some(d) if d == c => break,
                        Some('\\') if c == '"' && matches!(chars.peek(), Some('"' | '\\' | '$' | '`')) => {
                            item.text.push(chars.next().unwrap())
                        }
                        Some(d) => item.text.push(d),
                    }
                }
            }
            '\\' => {
                let next = chars.next().unwrap_or('\\');
                let item = word.get_or_insert(Word { text: String::new(), quoted: false });
                if !matches!(next, ' ' | '(' | ')' | ';' | '|' | '*' | '"' | '\'' | '&') {
                    item.text.push('\\');
                }
                item.text.push(next);
            }
            ' ' | '\t' => end_word(&mut word, &mut words),
            '|' | ';' | '\n' | '&' => {
                if c == '&' && word.as_ref().is_some_and(|item| item.text == "2>") {
                    word.as_mut().unwrap().text.push('&');
                    continue;
                }
                end_word(&mut word, &mut words);
                let doubled = chars.next_if_eq(&c).is_some() && matches!(c, '|' | '&');
                if c == '|' && doubled {
                    return Err("|| is not supported. Run the commands separately.".into());
                }
                if c == '&' && !doubled {
                    return Err("Background commands are not supported.".into());
                }
                if words.is_empty() {
                    if c == '\n' || c == ';' {
                        continue;
                    }
                    return Err(format!("Nothing before {c}"));
                }
                stages.push(std::mem::take(&mut words));
                if c != '|' {
                    chains.push(Chain { stages: std::mem::take(&mut stages), stop_on_failure: c == '&' });
                }
            }
            '>' if !matches!(&word, Some(item) if item.text == "2") => {
                return Err("This shell only reads. Use write_file or edit_file to change files.".into())
            }
            _ => word.get_or_insert(Word { text: String::new(), quoted: false }).text.push(c),
        }
    }
    end_word(&mut word, &mut words);
    if !words.is_empty() {
        stages.push(words);
    }
    if !stages.is_empty() {
        chains.push(Chain { stages, stop_on_failure: false });
    }
    Ok(chains)
}
