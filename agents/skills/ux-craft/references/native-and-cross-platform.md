# Cross-Platform Native Stack Mapping & Semantic Haptics

当界面从 Web / PWA 走向原生 App，或直接以原生栈开发时，按本手册做 **1:1 能力映射**，确保材质分层、同心圆角、可打断弹簧、触觉反馈与无障碍降级在各端保持同等水准（吸收并精修自 `app-craft-pro` + Apple iOS 26 HIG + Material 3 Expressive）。

---

## 1. 全链路能力 1:1 对照矩阵

| UX Craft 规范 | Web / PWA / Capacitor | SwiftUI (iOS 26+) | React Native (Reanimated 3 + RNGH 2) | Flutter 3.x |
| :--- | :--- | :--- | :--- | :--- |
| **安全区与视口** | `viewport-fit=cover` + `100dvh` + `env(safe-area-inset-*)` | 默认安全区；`.ignoresSafeArea()` 仅放背景层 | `react-native-safe-area-context` (`useSafeAreaInsets`) | `SafeArea` + `MediaQuery.paddingOf(context)` |
| **分层玻璃（仅控件层）** | Z1 实底/静谧阅读卡 + Z2 微噪点毛玻璃 + Z3 表镜切割控件 | 内容层禁 `.glassEffect()`；仅顶层控件用 `.glassEffect()` + `GlassEffectContainer(spacing:)` | `expo-blur` (`BlurView`) 仅放浮层/底栏 + `1px` 内描边 | `BackdropFilter` + `ImageFilter.blur` 仅放浮层/导航，禁套长列表项 |
| **滚动边缘柔焦** | 顶底柔和渐变遮罩（`pointer-events: none`） | `.scrollEdgeEffectStyle(.soft, for: .all)` | 顶底 `LinearGradient` 透明遮罩 | `ShaderMask` 边界渐隐 |
| **悬浮底栏随滑收缩** | 监听滚动方向切换紧凑态 | `TabView { ... }.tabBarMinimizeBehavior(.onScrollDown)` | `useAnimatedScrollHandler` 驱动胶囊高度与透明 | `NotificationListener<UserScrollNotification>` + 弹簧容器 |
| **同心圆角与超椭圆** | `R_inner = max(0, R_outer - p)` + `@supports (corner-shape: squircle)` | `.clipShape(.rect(corners: .concentric))` | 手算 `outer - padding` + `borderCurve: 'continuous'` | `ContinuousRectangleBorder` + `outer - padding` |
| **双类可打断弹簧** | `SpringDriver`（`effectsSmooth` / `spatialSnappy` / `spatialDroplet`） | `.smooth` / `.snappy` / `.bouncy` (WWDC23) | `withSpring(val, { damping, stiffness, velocity })`（禁止机械 `Animated.timing` 做手势回弹） | `SpringSimulation(SpringDescription(...))` |
| **惯性速度预测** | `projectVelocity(v, 0.998)` | `UIScrollView.DecelerationRate.normal` | `withDecay({ velocity, deceleration: 0.998 })` | `BouncingScrollPhysics` / `ClampingScrollSimulation` |
| **多档位跟手抽屉** | 弹簧抽屉 + 底层微缩 `scale(0.95)` + 关闭钮/Esc | `.sheet` + `.presentationDetents([.medium, .large])` | `@gorhom/bottom-sheet` + `useAnimatedStyle` | `DraggableScrollableSheet` / `showModalBottomSheet` |
| **左缘侧滑返回** | `0–34px` 左缘手势 + `-30%` 视差 | `NavigationStack` 原生交互式 Pop | `@react-navigation/native-stack` (`gestureEnabled: true`) | `CupertinoPageRoute` / `PopScope` 预测返回 |
| **共享元素原位展开** | `0.20s` 零重影 `clip-path` / FLIP | `.navigationTransition(.zoom)` / `.matchedGeometryEffect` | Reanimated `sharedTransitionTag` | `Hero(tag: 'item-id')` |
| **触觉反馈三分法** | `triggerHaptic(...)` 语义封装 | `.sensoryFeedback(.selection/.impact/.success, trigger:)` | `expo-haptics` (`selectionAsync` / `impactAsync` / `notificationAsync`) | `HapticFeedback.selectionClick()` / `lightImpact()` / `mediumImpact()` |
| **减弱动态与降透** | `@media (prefers-reduced-motion)` + JS 短路 + `@media (prefers-reduced-transparency)` | `@Environment(\.accessibilityReduceMotion)` & `\.accessibilityReduceTransparency` | `AccessibilityInfo.isReduceMotionEnabled()` & `isReduceTransparencyEnabled()` | `MediaQuery.disableAnimationsOf(context)` & `highContrastOf(context)` |

---

## 2. 三大原生栈精要片段

### 2.1 SwiftUI（iOS 26+ 分层 Liquid Glass + 同心圆角 + 无障碍降级）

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
                // Z1 内容层：绝不套 .glassEffect()，保持最高阅读对比度
                TaskRowView()
            }
            .navigationTitle("今天")
            .scrollEdgeEffectStyle(.soft, for: .all)
            .safeAreaInset(edge: .bottom) {
                // Z3 仅悬浮控制层使用 Liquid Glass；系统开启 Reduce Transparency 时自动回退实底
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

### 2.2 React Native（Reanimated 3 + Gesture Handler 2 · 速度预测与可打断弹簧）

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
    // 按速度预测落点：轻快下甩直接收起，不死卡 50% 距离
    const projected = translateY.value + ((event.velocityY / 1000) * 0.99) / (1 - 0.99);
    if (event.velocityY > 520 || projected > 240) {
      runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
      translateY.value = withSpring(600, { damping: 35, stiffness: 300, velocity: event.velocityY });
    } else {
      translateY.value = withSpring(0, { damping: 30, stiffness: 420, velocity: event.velocityY });
    }
  });
```

### 2.3 Flutter 3.x（弹性滚动物理 + 超椭圆同心圆角 + 共享元素）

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
          shape: ContinuousRectangleBorder(borderRadius: BorderRadius.circular(20)),
          child: TaskRowTile(item: items[index]),
        ),
      ),
    ),
  ],
);
```

---

## 3. 触觉三分法语义封装（Web + 原生桥接 + `userActivation` 门控）

按 Apple HIG 将触觉分为三类语义：**Selection（微刻度切换）**、**Impact（物理碰撞/吸附）**、**Notification（任务成功/警告/错误）**。在 Web 端调用 `navigator.vibrate` 前必须检查 `navigator.userActivation?.hasBeenActive`，避免未交互触发浏览器控制台告警。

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
