# Hub

A hub is one ntpo environment that runs your fleet. It is the ntpo server your
phone [pairs with](./remote-access.md#connect-your-phone-to-a-hub), and it holds
cloud runs.

The hub is off until you turn it on. **Settings → Hub** is hidden unless its
[optional feature](./notes.md) is on. The permission profiles below do not need the
hub. Make only one environment the hub.

Hub settings live in two places. **Settings → Hub** turns the hub on and lists
**Hub devices**: the machines the hub reaches for phones and agents. It shows the
environment you select at the top of Settings. **Settings → Connections** pairs
your phone.

## Turn it on

Open **Settings → Hub** and turn on **This machine is the hub**. **Cloud runs**
chooses whether Claude Cloud and Cursor Cloud runs start on the hub
or wherever a sign-in exists.

## Hub devices

**Hub devices** lists the SSH hosts you add, the ntpo servers you link, and the
hub's cloud machines. See [Hub devices](./remote-access.md#hub-devices) for adding
and removing them.

## Permission profiles

**Settings → Models and permissions → What agents may do on their own** limits
what agents do through ntpo, on every connected machine. It starts at **All
permissions**, which limits nothing. The narrower choices are the built-in
profiles: **This task only** is **observer**, **This computer only** is
**worker**, and **All but settings** is **manager**. An agent launched without
its own profile gets the one you chose. ntpo then refuses its requests to launch
or steer threads, work on other machines, manage the fleet or change settings
when the profile does not allow them. Agents allowed to create
worktrees, such as those under **worker** and **manager**, can also add and clone
projects; changing or deleting a project still needs permission to change settings.
An agent needs `pr.merge` to use ntpo's pull request merge and close tools. A
supervisor can start a merge manager only when its own grant allows merging;
otherwise, it asks a person through the decision inbox. Profiles do not control an
agent's own terminal: an agent with repository credentials can still open or merge
a pull request from there.

A profile's lane limit (`maxLanes`) also covers the subagents a coding agent
starts by itself. Codex and Claude run no more of them at once than the limit;
Claude Code older than 2.1.217 cannot count them, so ntpo keeps them off there.
Cursor, OpenCode and Pi can only turn them off, which ntpo does when the limit is 0. Grok and Antigravity cannot be limited. A changed limit applies from
the agent's next message; subagents already running keep going.

The choice covers your whole fleet. Changing it on one machine does the same on
every host connected to it, and the most recent change wins wherever you made it.
The row names each host where it is not in force yet, as **waiting** (not reached
yet) or **needs an ntpo update**; a host on an older ntpo cannot take the setting, and
agents cannot launch new threads on it while profiles are on. Follow-up messages
to threads already running there are still delivered, as they are to a host that
is still **waiting**, so your agents can keep steering their work. The agent is told
each time its limits may not apply on that host yet.
