/**
 * The project files the open tabs hold: a file is open in at most one tab, so which tab holds a path, the path a tab
 * about to open may keep, and why a save to a held file is refused. Paths are compared as the system does.
 */
import type { TabInfo, Tabs } from '../../tabs/index.ts';
import { samePath } from '../../platform/paths.ts';

/** The open tab whose project file is at `path`, leaving out the tab `except`. */
export function tabHolding(tabs: Pick<Tabs, 'list'>, path: string, except?: string): TabInfo | undefined {
  return tabs.list().find((t) => t.id !== except && t.path !== null && samePath(t.path, path));
}

/**
 * The path a project about to open in a tab may keep: none when an open tab holds that file, so the project that comes
 * second opens as an unsaved project with its changes, and saving it asks for a file.
 */
export function freePath(tabs: Pick<Tabs, 'list'>, path: string | null): string | null {
  return path !== null && tabHolding(tabs, path) ? null : path;
}

/** Why a project is not saved to the file `name`: another tab holds it. */
export function heldByAnotherTab(name: string): string {
  return `The project file “${name}” is open in another tab. Save under another name, or close that tab first.`;
}
