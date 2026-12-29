# NTPO interface guidelines

Apply these ten rules to desktop and web changes. Review the rendered task in both themes.

1. **Give each view a purpose.** Use at most one primary action. Name the result with a verb such as 연구 시작 or 조건 승인. Keep Korean and English equally specific. (Toss TDS)
2. **Use the type scale.** Reserve text-figure (40/44) once per assessed result delta. Page titles use text-page (22/30), questions and headings use text-section (18/26), and prose uses text-reading (15/25.5). Use text-detail (13/20) for choice explanations and text-meta (12/18) or text-xs only for metadata and captions. (TDS, SEED)
3. **Separate regions gently and keep color meaningful.** Use canvas, panel and elevated surfaces with ink, secondary-ink and muted-ink text, spacing, or a 1px divider between groups. Never nest bordered cards. Reserve `--experiment` (cyan) for active experiment series and focus, `--evidence-highlight` (volt `#eef538`) for at most one active cited cell/passage or active search match (inactive matches use a 2px underline), and semantic green/amber/crimson strictly for confirmed outcomes rather than provisional running states. (SEED)
4. **Keep one header.** Reserve 40px and respect the platform titlebar inset. Put files, snapshots, team, goal and stage editing in the overflow menu. Keep focus visible and controls clear of window buttons. (Apple HIG)
5. **Keep work in focus.** Chat starts on its own. A report, PDF or chart can share space with one supporting pane for chat or evidence. Reuse the pane or switch views at narrow widths. (Material 3)
6. **Act on the selection.** Show relevant actions while text, a claim or a data point is selected. Keep the source visible and allow dismissal by keyboard. (Spectrum)
7. **Ask one question at a time.** Clarify only ambiguity. Offer choices, free text, undo, cancel and early finish. Let users edit the final handoff. (Microsoft HAX)
8. **Distinguish suggestions from decisions.** Only show confirmed settings as facts. Keep internal instructions and tool identifiers out of user messages. Explain what will be sent. (HAX)
9. **Handle interruptions.** Omit empty optional widgets. Reserve space during loading and offer a retry or an alternate path after a failure. (IBM Carbon)
10. **Check changes before shipping.** Compare before/after captures at desktop and narrow widths. Check keyboard access, truncation and titlebar clearance. Run vp lint (including ntpo/research-ui), type checks and browser tests. (Vercel Web Interface Guidelines)
