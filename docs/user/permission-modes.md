# Permission modes

Permission modes control when an agent needs your approval to act. Choose a mode in the message
composer; it applies to that thread.

Set the default for new threads in **Settings → General → New threads → Permissions**.
Projects can override the environment default. New threads use this setting rather than the
mode of the thread you were viewing. The initial default is **Full access**; existing threads
and modes you choose in a draft keep their permissions.

| Mode                  | Behavior                                                                              |
| --------------------- | ------------------------------------------------------------------------------------- |
| **Supervised**        | Requests approval for commands and file changes.                                      |
| **Auto-accept edits** | Approves file edits automatically; other actions can still require approval.          |
| **Auto**              | Uses the provider's automatic review to approve routine actions and ask about others. |
| **Full access**       | Allows commands and edits without approval prompts.                                   |

Approve or reject requests in the conversation to let the agent continue. Each tool approval allows
only the operation it shows; ntpo does not offer a provider's session-wide or remembered approval
choices. Press 1 to approve or 2 to decline while an approval button has focus. Permission modes
do not prevent the agent from asking questions about the task. Subagent approval requests appear
in the parent conversation with the subagent's name, so you can respond without switching threads.

## Provider differences

Providers enforce permissions differently. Some read-only actions can proceed in **Supervised**.
**Auto** uses automatic review on Codex, Claude, Cursor, Grok, and Antigravity; providers without
an equivalent, including OpenCode, fall back to asking. On Grok and Antigravity, actions their review
does not approve come to you for approval.

Antigravity offers **Auto** only when your Antigravity sign-in provides its Auto mode; some accounts,
including some personal Google accounts, do not. Without it, an Antigravity thread already set to
**Auto** runs in **Supervised**.

Some providers, including Codex and Antigravity, change mode inside a running turn. Others
cannot, so on them ntpo refuses a mode change while a turn runs. On the web and desktop, a message
sent with another mode stays in the composer with the reason; send it again once the turn ends, or
press **Stop** first. On the phone, the message waits in its outbox, shows the reason, and goes out
under the new mode once the turn ends.

Grok offers no **Auto-accept edits**. A Grok thread already set to it runs in **Supervised**.

In **Full access**, commands that Codex's dangerous-command check would ask about run without
asking. Codex still asks before network access its managed network settings don't allow.

Claude can still ask in **Full access** when its settings disable bypass permissions or require
approval for an action.
While a Claude approval is pending, type a text reply to decline that request and give feedback
directly to the agent that asked, including a subagent. Other pending requests stay unanswered.

Antigravity can still send native approval requests in **Full access**.

See the [provider guides](./install.md#providers) for setup and provider-specific limits.
