# Cross-Platform Native Stack Mapping & Semantic Haptics

When a UI moves from Web / PWA to a native app, or is built natively from the start, use this reference as a **1:1 capability mapping**. It keeps material layers, concentric radii, interruptible springs, haptics and accessibility fallbacks at the same level on every platform (adapted from `app-craft-pro` + Apple iOS 26 HIG + Material 3 Expressive).

These mappings are defaults for a new build. The user's request, the project's brand or its existing design system overrides them. The reduced-motion and reduced-transparency fallbacks always apply.

---

## 1. Full 1:1 Capability Matrix

| UX Craft rule | Web / PWA / Capacitor | SwiftUI (iOS 26+) | React Native (Reanimated 3 + RNGH 2) | Flutter 3.x |
| :--- | :--- | :--- | :--- | :--- |
| **Safe area & viewport** | `viewport-fit=cover` + `100dvh` + `env(safe-area-inset-*)` | Safe area by default; `.ignoresSafeArea()` only on background layers | `react-native-safe-area-context` (`useSafeAreaInsets`) | `SafeArea` + `MediaQuery.paddingOf(context)` |
| **Layered glass (controls layer only)** | Z1 solid / quiet reading card + Z2 micro-grain acrylic + Z3 clear-cut controls | Keep `.glassEffect()` off the content layer; use `.glassEffect()` + `GlassEffectContainer(spacing:)` only on top-layer controls | `expo-blur` (`BlurView`) only on overlays and bottom bars + `1px` inner stroke | `BackdropFilter` + `ImageFilter.blur` only on overlays and navigation; do not wrap long list items in it |
| **Soft scroll edges** | Soft top/bottom gradient masks (`pointer-events: none`) | `.scrollEdgeEffectStyle(.soft, for: .all)` | Transparent top/bottom `LinearGradient` masks | `ShaderMask` edge fade |
| **Floating bottom bar shrinks on scroll** | Listen to scroll direction and switch to a compact state | `TabView { ... }.tabBarMinimizeBehavior(.onScrollDown)` | `useAnimatedScrollHandler` drives capsule height and opacity | `NotificationListener<UserScrollNotification>` + spring container |
| **Concentric radii & continuous (squircle) corners, required** | `R_inner = max(0, R_outer - p)` + `corner-shape: squircle` in the base layer; true circles `round` (`surfaces-and-materials.md` §6) | `RoundedRectangle(cornerRadius: r, style: .continuous)` / `.rect(cornerRadius: r, style: .continuous)`; nested shapes `.clipShape(.rect(corners: .concentric))` | Compute `outer - padding` by hand + `borderCurve: 'continuous'` (iOS 13+ only; Android draws circular corners) | `RoundedSuperellipseBorder` (Flutter 3.32+; check web builds) + `outer - padding`; not `ContinuousRectangleBorder`, which does not match the iOS shape |
| **Two families of interruptible springs** | `SpringDriver` (`effectsSmooth` / `spatialSnappy` / `spatialDroplet`) | `.smooth` / `.snappy` / `.bouncy` (WWDC23) | `withSpring(val, { damping, stiffness, velocity })` (avoid mechanical `Animated.timing` for gesture snap-back) | `SpringSimulation(SpringDescription(...))` |
| **Velocity projection** | `projectVelocity(v, 0.998)` | `UIScrollView.DecelerationRate.normal` | `withDecay({ velocity, deceleration: 0.998 })` | `BouncingScrollPhysics` / `ClampingScrollSimulation` |
| **Multi-detent draggable sheet** | Spring sheet + underlying page scales to `scale(0.95)` + close button / Esc | `.sheet` + `.presentationDetents([.medium, .large])` | `@gorhom/bottom-sheet` + `useAnimatedStyle` | `DraggableScrollableSheet` / `showModalBottomSheet` |
| **Left-edge swipe back** | `0–34px` left-edge gesture + `-30%` parallax | `NavigationStack` native interactive pop | `@react-navigation/native-stack` (`gestureEnabled: true`) | `CupertinoPageRoute` / `PopScope` predictive back |
| **Shared element expands in place** | `0.20s` `clip-path` / FLIP with no ghosting | `.navigationTransition(.zoom)` / `.matchedGeometryEffect` | Reanimated `sharedTransitionTag` | `Hero(tag: 'item-id')` |
| **Three haptic categories** | `triggerHaptic(...)` semantic wrapper | `.sensoryFeedback(.selection/.impact/.success, trigger:)` | `expo-haptics` (`selectionAsync` / `impactAsync` / `notificationAsync`) | `HapticFeedback.selectionClick()` / `lightImpact()` / `mediumImpact()` |
| **Reduced motion & reduced transparency** | `@media (prefers-reduced-motion)` + JS short-circuit + `@media (prefers-reduced-transparency)` | `@Environment(\.accessibilityReduceMotion)` & `\.accessibilityReduceTransparency` | `AccessibilityInfo.isReduceMotionEnabled()` & `isReduceTransparencyEnabled()` | `MediaQuery.disableAnimationsOf(context)` & `highContrastOf(context)` |

---

## 2. Key Snippets for the Three Native Stacks

### 2.1 SwiftUI (iOS 26+ layered Liquid Glass + concentric radii + accessibility fallbacks)

```swift
struct TaskWorkspaceView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @State private var showComposer = false
    @State private var savedCount = 0
    @Namespace private var glassNS

    var body: some View {
        NavigationStack {
            List {
                // Z1 content layer: no .glassEffect(), keep the highest reading contrast
                TaskRowView()
            }
            .navigationTitle("今天")
            .scrollEdgeEffectStyle(.soft, for: .all)
            .safeAreaInset(edge: .bottom) {
                // Z3: only the floating control layer uses Liquid Glass; falls back to a solid background when the system enables Reduce Transparency
                GlassEffectContainer(spacing: 24) {
                    HStack(spacing: 12) {
                        Button("新建任务") {
                            let anim: Animation? = reduceMotion ? nil : .snappy(duration: 0.24)
                            withAnimation(anim) { showComposer = true }
                        }
                        .glassEffectID("compose", in: glassNS)
                    }
                    .padding(10)
                    .background(reduceTransparency ? Color(.systemBackground) : .clear)
                    .clipShape(.rect(corners: .concentric))
                }
            }
            .sheet(isPresented: $showComposer) {
                ComposerSheet(onSave: { savedCount += 1 })
                    .presentationDetents([.medium, .large])
                    .presentationDragIndicator(.visible)
            }
            .sensoryFeedback(.success, trigger: savedCount)
        }
    }
}
```

### 2.2 React Native (Reanimated 3 + Gesture Handler 2 · velocity projection and interruptible springs)

```tsx
import { Gesture } from "react-native-gesture-handler";
import { useSharedValue, withSpring, runOnJS } from "react-native-reanimated";
import * as Haptics from "expo-haptics";

const translateY = useSharedValue(0);

const dismissPan = Gesture.Pan()
  .onUpdate((event) => {
    translateY.value = Math.max(0, event.translationY);
  })
  .onEnd((event) => {
    // Project the landing point from velocity: a quick downward flick dismisses, with no fixed 50% distance threshold
    const projected = translateY.value + ((event.velocityY / 1000) * 0.99) / (1 - 0.99);
    if (event.velocityY > 520 || projected > 240) {
      runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
      translateY.value = withSpring(600, { damping: 35, stiffness: 300, velocity: event.velocityY });
    } else {
      translateY.value = withSpring(0, { damping: 30, stiffness: 420, velocity: event.velocityY });
    }
  });
```

### 2.3 Flutter 3.x (bouncing scroll physics + squircle concentric radii + shared elements)

```dart
CustomScrollView(
  physics: const BouncingScrollPhysics(parent: AlwaysScrollableScrollPhysics()),
  slivers: [
    const CupertinoSliverNavigationBar(largeTitle: Text('今天')),
    SliverList.builder(
      itemCount: items.length,
      itemBuilder: (context, index) => Hero(
        tag: 'task-${items[index].id}',
        child: Material(
          shape: RoundedSuperellipseBorder(borderRadius: BorderRadius.circular(20)),
          child: TaskRowTile(item: items[index]),
        ),
      ),
    ),
  ],
);
```

---

## 3. Three-Category Semantic Haptic Wrapper (Web + Native Bridge + `userActivation` Gate)

Following Apple HIG, split haptics into three semantic types: **Selection (small detent changes)**, **Impact (physical collision or snap)** and **Notification (task success, warning or error)**. On the Web, check `navigator.userActivation?.hasBeenActive` before you call `navigator.vibrate`, so the browser does not log a console warning before the user has interacted.

```ts
export type HapticKind =
  | "selection"
  | "impactLight"
  | "impactMedium"
  | "success"
  | "warning"
  | "error";

const VIBRATION_PATTERNS: Record<HapticKind, number[]> = {
  selection: [8],
  impactLight: [12],
  impactMedium: [20],
  success: [14, 46, 22],
  warning: [20, 40, 20],
  error: [28, 36, 28],
};

interface NativeHapticBridge {
  postMessage?: (payload: { type: HapticKind }) => void;
}

/** Triggers semantic haptic feedback via native WebView bridge, gated Web Vibration API, and a DOM event. */
export function triggerHaptic(type: HapticKind = "selection"): void {
  if (typeof window === "undefined") return;
  const win = window as unknown as {
    webkit?: { messageHandlers?: { haptics?: NativeHapticBridge } };
    AppNativeHaptics?: NativeHapticBridge;
  };
  const bridge = win.webkit?.messageHandlers?.haptics ?? win.AppNativeHaptics;
  if (bridge && typeof bridge.postMessage === "function") {
    bridge.postMessage({ type });
  } else if (
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function" &&
    (!("userActivation" in navigator) || navigator.userActivation.hasBeenActive)
  ) {
    try {
      navigator.vibrate(VIBRATION_PATTERNS[type]);
    } catch {
      // Ignore unsupported browser vibration blocks.
    }
  }
  window.dispatchEvent(new CustomEvent("ux:haptic", { detail: { type, ts: Date.now() } }));
}
```
