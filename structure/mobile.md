# Mobile

`apps/mobile` is the React Native app. It is not a wrapped `apps/web`. Navigation is React
Navigation: `apps/mobile/src/App.tsx` builds `createStaticNavigation(RootStack)`, and
`apps/mobile/src/Stack.tsx` is that stack. Pairing and saved environments are screens under
`apps/mobile/src/features/connection/`, using `apps/mobile/src/features/connection/pairing.ts`.
The connection commands go through `@ntpo/client-runtime/connection`, the same package the web
app uses. See [`client-runtime.md`](client-runtime.md).
ntpo Connect is coming soon; `apps/mobile/src/features/cloud/publicConfig.ts` disables cloud config through `@ntpo/shared/ntpoConnect`.

`apps/mobile/app.config.ts` is the Expo config. `slug` is `"ntpo"`. Names, URL schemes, and store
ids come from `MOBILE_APP_IDENTITY` in `packages/shared/src/mobileAppIdentity.ts`:

| Variant     | App name     | Scheme         | iOS and Android id                |
| ----------- | ------------ | -------------- | --------------------------------- |
| production  | ntpo         | `ntpo`         | `org.ntroppo.ntpo.mobile`         |
| development | ntpo Dev     | `ntpo-dev`     | `org.ntroppo.ntpo.mobile.dev`     |
| preview     | ntpo Preview | `ntpo-preview` | `org.ntroppo.ntpo.mobile.preview` |

ntpo bot on this surface is `apps/mobile/src/features/ntpo-bot/NtpoBotScreen.tsx`. The screen reads
`NtpoBotRow` values from `@ntpo/client-runtime/ntpoBot` and sends through
`useMobileNtpoBotSession`. Home remembers thread mode versus bot mode in
`apps/mobile/src/features/ntpo-bot/ntpoBotHomeMode.ts`. The bot's server, and the rule that worker
threads are separate from the bot transcript, are [`channels.md`](channels.md).

The app talks to a server the user pairs. It does not bundle `apps/server`. Local Android builds
and the EAS path are `apps/mobile/README.md` and `docs/operations/mobile-testflight.md`.

The font utilities in `apps/mobile/global.css` are `font-ntpo-*`. The native modules under
`apps/mobile/modules/` keep their upstream `t3-` module and `T3` view names, because renaming them
needs an iOS and Android build. Android posts agent notifications on the `agent-alerts` and
`agent-activity` channels.
