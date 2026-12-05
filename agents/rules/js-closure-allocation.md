---
paths:
  - "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte}"
---

# Closure Allocation on Short-Lived Objects · Discipline (default)

JavaScript and TypeScript only. It adds one shape limit to the closure shape limits in `abstraction-closures.md`.

No function literal assigned straight to a property of a short-lived object (`obj.f = () => ...`, `obj[key] = function () {}`). V8 allocates such a literal directly in old space, on the guess that it is a long-lived method. On a type created and disposed often (per request, call, stream or operation), that old closure keeps its captured context and the young instance behind it alive through every minor GC, so the instance is promoted and freed only by a major GC. Prefer a method on the owner or a module-level function that receives the state. When a per-instance closure is required, create it where it is allocated young: an object literal, a call argument or a class field initializer (a named local arrow is excluded by the local-function rule). One measured case: 258 vs 67 bytes kept per disposed instance and 12% slower create-dispose, fixed by changing only the allocation form. On two other hot paths the effect was within noise, so before changing existing per-message or per-frame code, settle a suspected case with an A/B against an A/A baseline (heap kept per instance after a forced GC, minor-GC count). Long-lived objects are not affected.
