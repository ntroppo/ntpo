import { useGT, useMessages } from "gt-react";
import { Link, useLocation } from "@tanstack/react-router";
import { Fragment } from "react";

import { SETTINGS_PAGE_LEADS } from "./settingsNav";
import { SETTINGS_SECTION_LABELS, type SettingsPath } from "./settingsSearch";
import { isSettingsPathEnabled } from "./settingsSearchFeatures";

function settingsPath(pathname: string): SettingsPath | null {
  const normalized = pathname.replace(/\/+$/, "");
  return normalized in SETTINGS_SECTION_LABELS ? (normalized as SettingsPath) : null;
}

/** Names the page for assistive tech and says in one line what it holds. */
export function SettingsPageLead() {
  const gt = useGT();
  const m = useMessages();
  const pathname = useLocation({ select: (location) => location.pathname });
  const path = settingsPath(pathname);
  if (path === null) return null;
  const lead = SETTINGS_PAGE_LEADS[path];
  const related = lead?.related?.filter((link) => isSettingsPathEnabled(link.to));
  return (
    <>
      <h1 className="sr-only">{m(SETTINGS_SECTION_LABELS[path])}</h1>
      {lead ? (
        <p className="px-3 text-sm text-pretty text-muted-foreground sm:px-4">
          {m(lead.text)}
          {related?.length ? (
            <>
              {" "}
              <span className="whitespace-nowrap">{gt("See also:")}</span>{" "}
              {related.map((link, index) => (
                <Fragment key={m(link.label)}>
                  {index > 0 ? " · " : null}
                  <Link
                    to={link.to}
                    {...(link.hash ? { hash: link.hash } : {})}
                    hashScrollIntoView={false}
                    className="text-foreground/80 underline underline-offset-2 hover:text-foreground focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {m(link.label)}
                  </Link>
                </Fragment>
              ))}
            </>
          ) : null}
        </p>
      ) : null}
    </>
  );
}
