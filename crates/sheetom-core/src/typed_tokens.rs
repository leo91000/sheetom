use std::fmt::Write;

use cssparser::{Token, TokenSerializationType, TokenizerWithSpans};

use crate::{run_guarded, validate_declaration_value_input, EngineError, ResourceLimits};

/// Return raw CSS tokens and the decoded names needed to reify Typed OM values.
/// Strings are length-prefixed in UTF-16 units, the JavaScript indexing unit.
pub fn typed_value_tokens(source: &str) -> Result<String, EngineError> {
    validate_declaration_value_input(source, ResourceLimits::default())?;
    run_guarded(|| {
        let mut tokens = TokenizerWithSpans::new(source);
        let mut encoded = String::new();
        while let Ok(token) = tokens.next_token() {
            let (kind, name) = match &token.token {
                Token::Ident(name) => ('i', Some(name.as_ref())),
                Token::Dimension { unit, .. } => ('d', Some(unit.as_ref())),
                Token::Function(name) => ('f', Some(name.as_ref())),
                Token::Number { .. } => ('n', None),
                Token::Percentage { .. } => ('p', None),
                Token::UnquotedUrl(_) => ('u', None),
                Token::WhiteSpace(_) => ('s', None),
                Token::Comment(_) => ('c', None),
                Token::ParenthesisBlock | Token::SquareBracketBlock | Token::CurlyBracketBlock => {
                    ('(', None)
                }
                Token::CloseParenthesis | Token::CloseSquareBracket | Token::CloseCurlyBracket => {
                    (')', None)
                }
                Token::Comma => (',', None),
                Token::Delim(_) => ('=', None),
                _ => ('?', None),
            };
            let raw = &source[token.start.byte_index()..token.end.byte_index()];
            encoded.push(kind);
            write_field(&mut encoded, raw)?;
            if let Some(name) = name {
                write_field(&mut encoded, name)?;
            }
        }
        Ok(encoded)
    })
}

fn write_field(encoded: &mut String, value: &str) -> Result<(), EngineError> {
    write!(encoded, "{}:{value}", value.encode_utf16().count())
        .map_err(|error| EngineError::Serialize(error.to_string()))
}

/// Concatenate independently supplied fragments without merging adjacent CSS tokens.
/// Fragments are length-prefixed in UTF-8 bytes.
pub fn serialize_typed_fragments(mut encoded: &str) -> Result<String, EngineError> {
    run_guarded(|| {
        let mut css = String::new();
        let mut previous = TokenSerializationType::default();
        while !encoded.is_empty() {
            let invalid = || EngineError::Parse("invalid typed fragment length".to_owned());
            let (length, fields) = encoded.split_once(':').ok_or_else(invalid)?;
            let count = length.parse::<usize>().map_err(|_| invalid())?;
            let fragment = fields.get(..count).ok_or_else(invalid)?;
            encoded = &fields[count..];

            let mut tokens = TokenizerWithSpans::new(fragment);
            if let Ok(first) = tokens.next_token() {
                let first_type = first.token.serialization_type();
                if previous.needs_separator_when_before(first_type) {
                    css.push_str("/**/");
                }
                previous = first_type;
                while let Ok(next) = tokens.next_token() {
                    previous = next.token.serialization_type();
                }
            }
            css.push_str(fragment);
        }
        Ok(css)
    })
}
