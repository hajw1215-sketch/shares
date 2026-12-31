# Lumen · a second React import

[Source](ui/Exposure.tsx) · [Generated test](verified/plan.json) · [Patch](verified/patch-0.json) · [Corrected TSX](verified/fixed/ui/Exposure.tsx) · [Receipt](verified/receipt.json)

![Exposure timer at five seconds](verified/frame-0.webp)

This deliberately broken exposure timer uses a custom entry point and an inline state update. The [scoreboard](../rally/) uses JSX, an imported TypeScript function and CSS. Neither requires a project manifest for ShareS.

The developer PC supplied a rule in English.

> The timer begins at 5 seconds. Each Double multiplies the current seconds by two. Restore returns the timer to 5 seconds.

The local model saw the rendered panel and proposed **Double → Double → Restore**. The second laptop started at 5 and returned **7 → 9 → 5**. The agent identified the state argument, replaced `seconds + 2` with `seconds * 2` and redeployed the project. Both fresh runs returned **10 → 20 → 5**. The final frame alone looks identical to the initial frame. The intermediate states in the receipt establish the difference. The successful run took 45.5 seconds after an earlier local inference worker failure.

## Reproduce

Follow the [setup and scope notes](../rally/) and run the following from the repository root. The first command uses recorded data. The second starts a new field run on a registered test browser.

```sh
npm run replay:import -- projects/lumen projects/lumen/verified
npm run agent:import -- projects/lumen "Test laptop" ./lumen-run "The timer begins at 5 seconds. Each Double multiplies the current seconds by two. Restore returns the timer to 5 seconds." ui/Exposure.tsx
```
