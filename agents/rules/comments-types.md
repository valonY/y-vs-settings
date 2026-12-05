---
paths:
  - "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte,rs,go,py,java,kt,swift,c,h,cc,cpp,hpp,cs,rb,php}"
---

# Comments & Types · Discipline (default)

Applies to all languages.

- **Comments.** Comment logic that is not self-evident, function and method definitions, and special variable definitions, especially enums, flag sets and sentinel or magic values (explain intent and allowed values). Never restate obvious code.
- **Typed languages** (TS/TSX, Rust, Go and others): express types in the language's own type system. Do not add JSDoc or type-comment annotations for types; they are redundant and can conflict. Use doc-comments only for prose that adds value (intent, `@deprecated`, `@example`, why-notes).
- **Untyped JS** (JS/MJS/CJS): JSDoc is the type layer. Write it on exported and public functions with complete, accurate type information (`@param`, `@returns`, `@throws`), and prefer precise shapes over vague ones.
