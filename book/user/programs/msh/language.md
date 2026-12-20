---
title: The msh language
description: The syntax and values of msh, the shell of Mikros. The lexical rules, the statements and expressions with their precedence, the types of values and their literals, and the parser's messages.
---

## Overview

`msh` reads a script, a line of the prompt or a text given with `-c` as a block of statements. A statement is a command line, an expression, an assignment or a keyword form. Commands take words and values: the language has numbers, sizes, durations, dates, strings, lists and records, which pipelines can carry as they are. This page describes the syntax that the parser accepts and the values that the operators work on; what the statements do is on [the page on running code](evaluation.md), and the way a session starts on the [msh page](index.md).

## Model

### Lexical rules

| Rule | Behavior |
|---|---|
| Lines | Counted by line feeds. A carriage return before a line feed is also a statement end. |
| Blanks | A space or a tab. A `\` right before a line feed (or a carriage return and a line feed) continues the line; at the end of the text it is `a line is missing after `\``, which a prompt answers by asking for another line. |
| Comments | `#` to the end of the line, skipped only between statements and inside brackets and blocks. After command words a `#` is an ordinary word. |
| Statement ends | A line feed, a carriage return, `;`, the end of the text, and `}` inside a block. Only spaces and a comment may stand between the end of a statement and the next. |
| Keywords | `let if for while match fn param try use return delete extern`, recognized only at the start of a statement and only as a whole word (not followed by a letter, digit, `_`, `-` or `.`). `else`, `catch`, `in`, `from`, `cached`, `complete`, `not`, `and`, `or`, `true`, `false`, `null` and `_` have a meaning only in the forms that name them. |
| Names | A name starts with an ASCII letter or `_` and goes on with letters, digits, `_` and `-`; a variable's name has letters, digits and `_` only. |
| Bare words | End at a blank or one of `\| ; & > < ( ) { } [ ]`. `#`, `=`, `,`, `*`, `?` and a `~` after the first character are ordinary, and a `$` before a letter or `_` starts a variable. A bare word has no backslash escape. |
| Single quotes | `'...'` holds any characters, a line feed included, with no escape, and ends at the next `'`. |
| Double quotes | `"..."` takes the escapes `\n \t \r \0 \" \\ \$ \{ \}` and `\u{H}` with one to six hexadecimal digits for a Unicode scalar value, and any other `\` is an error (`` `\x` is not an escape ``). `$name` interpolates a variable, with a path such as `$name.field.0`; `{expr}` interpolates an expression; a `$` that no name follows is itself. A line feed may stand inside. |
| Keys and field names | A name, or single quotes, or double quotes with no interpolation. |

A word is made of parts: bare text, quoted text, variables, expressions in parentheses, and a `~` or `~user` at its start. Quoted parts join the bare parts next to them into one argument, bare parts can be globbed and quoted parts cannot, and a word that is one `$list...` gives an argument for each item.

### Statements

A block is statements separated by line feeds or `;`. A statement is:

| Form | Syntax |
|---|---|
| A pipeline | `command ( \| command )* [&]`; a command is a list of words and redirections in any order with at least one word, with `NAME=value` or `env.NAME=value` words before it that set its environment, or `(expression)` alone; an argument is a word, `{ block }`, `[list]` or `(expression)` |
| Redirections | `> WORD`, `>> WORD`, `< WORD`, `2> WORD`, `2>&1`, `>&2`; a target is a word or `(expression)`; there is no `2>>`. `&&` and `\|\|` do not exist. |
| An expression | One that starts with `$ ( " ' [ {`, a number, or `not true false null`; it may be piped with `\|` into commands. A statement that begins with a quote or a variable is an expression, so it cannot be a command name. |
| Assignment | `TARGET = value`, `TARGET += value`, `TARGET -= value`, the target a name or `env.NAME` with an optional path (`.field`, `.0`); the tight form `NAME=value` with no spaces takes one word or one expression, and when a command follows it is an environment prefix of that command instead |
| `let` | `let NAME = value` |
| `if` | `if CONDITION BLOCK [else BLOCK \| else if ...]`, the `else` possibly on a later line |
| `while` | `while CONDITION BLOCK` |
| `for` | `for NAME in ITEMS BLOCK`, items an expression or words up to the `{` |
| `match` | `match OPERAND { PATTERN [if EXPRESSION] => BLOCK ... }`, the value an operand (a variable with its path, a literal, a parenthesised expression, a list or a record), so a longer expression is written in parentheses |
| `try` | `try BLOCK catch NAME BLOCK` |
| `fn` | `fn NAME ( PARAMETER, ... ) BLOCK`, a parameter `NAME [: TYPE]` or `--NAME [: TYPE] [= EXPRESSION]`, commas optional |
| `param` | `param --NAME : TYPE [= EXPRESSION]` for the options of a script |
| `use` | `use WORD` |
| `return` | `return [value]` |
| `delete` | `delete $NAME` (with a path) or `delete env.NAME` |
| `extern` | `extern COMMAND SUBCOMMAND* ( ITEM, ... ) [complete]`, an item `--long[(-s)] : TYPE ["description"]`, `-s : TYPE ["description"]`, or `[...]LABEL[?] : TYPE ["description"]`; a type is required |

A condition is an expression when one starts, otherwise a pipeline that stops before the `{`. A value on the right of `let`, `=` and `return` is an expression, optionally piped into commands, or a pipeline whose value is taken; a `-` before a digit, `.`, `$` or `(` is negation there. A word that starts with `[` is a list, not a glob, so `ls [ab]*` does not glob as written. `{}` in a statement or expression is the empty record, and in `if x {}` the empty block. A pattern is alternatives `P \| P`, `_`, a name that binds (not `true`, `false`, `null`), a literal (numbers, sizes, durations, dates, strings, booleans, `null`; a negative number does not parse), a range `LITERAL..LITERAL` (only here), a list `[P P ...rest]` and a record `{key: P}`.

### Expressions

| Level | Operators | Notes |
|---|---|---|
| 1 (lowest) | `or` | Both sides bool |
| 2 | `and` | Both sides bool |
| 3 | `== != < <= > >= =~ !~` | `=~` and `!~` match a string against a regular expression, not anchored |
| 4 | `??` | The right side when the left is `null` or a variable that is not set |
| 5 | `+ -` | |
| 6 | `* / %` | |
| 7 | prefix `-` and `not` | |
| 8 | An operand with its access | `.NAME`, `.0`, `."quoted"`, `.$NAME`, `.(expression)`; `?` after `(...)` propagates an error |

All binary operators associate to the left, and an operator at the end of a line continues the expression on the next. An operand is a variable with its path (`$name`, `$env.NAME`, `$list...`), a string, `(expression)` or `(pipeline)`, a list `[a, b]` (an item is an expression or a bare word, commas optional), a record `{key: value}`, a literal, `true`, `false` or `null`. `1 -2` is a subtraction.

### Values

| Type | Literals and rules |
|---|---|
| `null`, `bool` | `null`, `true`, `false` |
| `int` | Decimal digits with `_`, or `0x` and hexadecimal digits; 64 bits; overflow is `the result is too large` |
| `float` | `1.5`, `.5`, `1e5`, `1E-3`; a `.` needs a digit after it |
| `size` | A number directly followed by `b kb mb gb tb pb` (powers of 1000) or `kib mib gib tib pib` (powers of 1024), stored in bytes, fractions rounded; units are case sensitive and `5 kb` with a space is a number and a word |
| `duration` | A number directly followed by `ns us ms s min h day wk`, stored in nanoseconds |
| `date` | `YYYY-MM-DD`, optionally `THH:MM[:SS[.fraction]]` (digits of the fraction past the ninth are dropped) and a zone `Z`, `+HH:MM` or `-HH:MM` after a time; a date with no zone is UTC; the month, day, hour (to 23), minute and second (to 59) are checked and the offset is not |
| `string` | `'text'`, or `"text"` with interpolation |
| `list`, `record` | `[ ... ]`, `{key: value, ...}`; a record keeps its keys in the order written |

An operator applies to these kinds only: `+` to numbers, sizes, durations, strings and lists (concatenation) and to a date and a duration; `-` also to two dates (a duration); `*` and `/` to a size or a duration and a number, and to numbers (integer division and remainder on two integers, an error for a zero divisor; a float divided by zero is infinite or NaN); a mix of int and float is float. `==` compares dates as instants, lists and records member by member, an int and a float as numbers (through floating point, so integers beyond 2^53 may compare equal), and other kinds by equality, so that a size of `1kb` is not an int `1000`; the order operators work on sizes, durations, dates, strings (by bytes) and numbers. Anything else is `` `OP` does not take a A and a B ``. A condition must be a bool (`a condition must be a bool, not a KIND`). Access errors are `the record has no field NAME`, `a KIND has no fields`, `the list has no item N` and `a KIND has no items`.

**Printing.** A scalar is written as text: a float in the form that keeps a `.` or an `e`, a size and a duration in the largest unit that divides them exactly (`0b`, `0ns` for zero), a date in ISO 8601, a list or record as JSON. As JSON, sizes and durations are numbers of bytes and nanoseconds, and a float that is not finite is `null`. As the input of a program a list of scalars is one item to a line, a record or a list of records one JSON object to a line, and a scalar with a line feed. At the prompt a record or a list of records is a table whose columns are the keys of all the rows, in the order of their first appearance. `from json` reads one JSON value (`not JSON: WHAT at character N`, where `WHAT` is one of `an unknown word`, ``a `:` expected``, ``a `,` or `}` expected``, ``a `,` or `]` expected``, `a value expected`, `text after the JSON value`, `a string expected`, `an unterminated string`, `a bad escape` and `a bad number`), with numbers as ints when they fit and else floats.

## Failure modes

Syntax errors are written as `msh: NAME:LINE: MESSAGE` for a script and `msh: MESSAGE` at the prompt, and an error at the end of the text is incomplete: the prompt then asks for another line.

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| `a name is expected here`, `a word is expected here`, `a pattern is expected here`, `a choice is expected here` | A name, a word, a pattern or a choice is missing | The text is not run | Correct the text |
| `X is missing`, `X is expected here` | A required token (`{`, `)`, `:` and a type, `}` after an interpolation) is missing, at the end of the text and in the middle | The text is not run | Correct the text |
| `this `}` closes nothing`, `this `]` closes nothing` | An unbalanced closing bracket | The text is not run | Correct the text |
| `a statement ends here, before a newline or `;`` | A statement is followed by more on its line | The text is not run | Correct the text |
| `a command is missing after `\|``, `a command is missing`, `a command is missing after these words` | A pipeline or a line of only redirections or environment words | The text is not run | Correct the text |
| `a redirection's file is missing`, `a redirection's file is expected here` | A redirection with no target | The text is not run | Correct the text |
| `this `[` has no matching `]``, `the index is too large` | A glob bracket or an index | The text is not run | Correct the text |
| `the closing `'` is missing`, `the closing `"` is missing` | An unterminated string | The text is not run | Correct the text |
| `` `\X` is not an escape ``, `` `\u{...}` needs one to six hexadecimal digits ``, `not a Unicode scalar value` | A bad escape | The text is not run | Correct the text |
| `an operand is missing after `OP``, `an expression is missing`, `an expression is expected here; quote text in expressions` | An incomplete expression | The text is not run | Correct the text |
| `` `in` is expected here ``, `` `catch` is expected after the block of `try` ``, `` `=>` is expected here `` | A keyword form that lacks its part | The text is not run | Correct the text |
| ``X is not a type``, `` `--name` is expected here `` | A bad type or option in `fn`, `param` or `extern` | The text is not run | Correct the text |
| `a hexadecimal number needs digits`, `the number is too large`, `a number is followed by letters it cannot take`, `not a number`, `the value is too large`, `` `U` is not a size or duration unit ``, `a time needs hours and minutes`, `not a valid date` | A bad literal | The text is not run | Correct the text |
| `a command is expected here`, `the loop's block is missing`, `` `delete` takes `$name` or `env.NAME` ``, `a list of choices needs one at least`, `` `from` takes a pipeline in parentheses ``, `` `(` and a pipeline are missing after `from` ``, `a pattern's string cannot interpolate` | A command, a block, a deletion target, a list of choices, a `from` source or a pattern is malformed | The text is not run | Correct the text |

A name that is declared with `-` can be declared and not read back, since a variable's name has no `-`; the parser limits no nesting depth.
