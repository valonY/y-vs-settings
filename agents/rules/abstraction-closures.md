---
paths:
  - "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte,rs,go,py,java,kt,swift,c,h,cc,cpp,hpp,cs,rb,php}"
---

# Abstraction Over Closures · Discipline (default)

Applies to all languages; repo-local rules may add language-specific detail. The aim is readable, maintainable code, not a closure count. New and modified code follows these rules. Fix an existing violation only when its owner is intentionally changed, not in an unrelated task.

- **Named abstractions.** Model each concept as a class, struct or object type with private state, or as a module with an explicit context type. Do not build a component as one factory function whose inner functions share captured variables.
- **One job per named function** (encoding, mapping, validation, retry, conflict detection, error normalization). Split a function that does several jobs in sequence along those jobs.
- **Explicit state.** Pass state as parameters or through the owning object. Do not reach into an enclosing scope for state that belongs to a component.
- **Shared behaviour lives once**, in its correct owner, instead of being repeated per caller.
- **Where closures are allowed.** Small inline callbacks, event listeners, deliberately private module-level state, and short forwarding callbacks that capture only the owning object and forward to its method or field (for example `send: (frame) => this.send(frame)` in a handle or port object, passed as an argument or object property). A closure never forms the backbone of a component.
- **Closure shape limits.**
  - One callback level: a callback body contains no other callback or function expression.
  - No local function declarations: a function or method body declares no named function and no named function-valued variable. Move the helper to module level or make it a method, and pass the state it needs as parameters.
  - Recursion at module level: a recursive helper is a standalone function or method that receives its state as parameters, never an inner function recursing over captured variables.
  - Retry and fallback logic is an explicit loop or a named state machine.
  - No function literal assigned straight to a property of a short-lived object (`obj.f = () => ...`, `obj[key] = function () {}`). V8 allocates such a literal directly in old space, on the guess that it is a long-lived method. On a type created and disposed often (per request, call, stream or operation), that old closure keeps its captured context and the young instance behind it alive through every minor GC, so the instance is promoted and freed only by a major GC. Prefer a method on the owner or a module-level function that receives the state. When a per-instance closure is required, create it where it is allocated young: an object literal, a call argument or a class field initializer (a named local arrow is excluded by the local-function rule). One measured case: 258 vs 67 bytes kept per disposed instance and 12% slower create-dispose, fixed by changing only the allocation form. On two other hot paths the effect was within noise, so before changing existing per-message or per-frame code, settle a suspected case with an A/B against an A/A baseline (heap kept per instance after a forced GC, minor-GC count). Long-lived objects are not affected.
- **No pass-through layers.** Do not add a function, class, module or adapter that only forwards to another one, including as a fix for a closure or length finding. Forwarding callbacks inside one object literal are not a layer.
- **Length is a review signal, not a target.** In review, fix or justify each of the following; arbitrary splitting to satisfy a number is not a fix. Nested callbacks and local function declarations are not signals: the shape limits forbid them outright.
  - a function over about 150 lines;
  - a function reading many variables from an enclosing scope;
  - an object literal with many forwarding callbacks, which may need to become a named type implemented by a class.
