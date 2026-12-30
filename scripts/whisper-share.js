import { L, mod } from "./constants.js";
import { esc, formDialog } from "./lib.js";
import { setting } from "./settings.js";

/*
 * Whispers the GM shows to more people inside the archive viewer. Kept in one world setting keyed by message id,
 * so neither the message (its recipients, the chat log) nor the archive file changes, and a share made on the
 * live log still holds once the message is archived or merged.
 */

/** {messageId: userId[]} */
const getShares = () => setting("whisperShares") ?? {};

/** Ids of the users the GM showed this message to. */
export const sharedWith = (id) => getShares()[id] ?? [];

export const isSharedWithMe = (id) => sharedWith(id).includes(game.user.id);

/** Is this serialized message a whisper or a blind message? */
export const isSecret = (m) => !!(m.whisper?.length || m.blind);

/** Could this player read the serialized message without a share? */
export function seesByDefault(m, userId) {
  if (m.blind) return false;
  if (m.whisper?.length) return m.userId === userId || m.whisper.includes(userId);
  return true;
}

/** A copy of a live message as its recipient would get it: whispered roll totals are hidden from everybody else. */
export const readableCopy = (message) => message.clone({ whisper: [...message.whisper, game.user.id], blind: false }, { keepId: true });

/** Label of the badge on a shared card: names for the GM, "shown to you" for the player it was shown to. */
export function shareLabel(id) {
  const ids = sharedWith(id);
  if (!game.user.isGM) return ids.includes(game.user.id) ? L("Share.ToMe") : "";
  const names = ids.map((uid) => game.users.get(uid)?.name).filter(Boolean);
  return names.length ? L("Share.ToUsers", { names: names.join(", ") }) : "";
}

/**
 * Show messages to players, or stop showing them (GM).
 * @param {object[]} messages  Serialized messages.
 * @param {{add?: string[], remove?: string[]}} change  User ids.
 */
export async function updateShares(messages, { add = [], remove = [] } = {}) {
  if (!game.user.isGM) return;
  const shares = foundry.utils.deepClone(getShares());
  for (const m of messages) {
    if (!m.id || !isSecret(m)) continue;
    const users = new Set(shares[m.id] ?? []);
    for (const uid of add) if (!seesByDefault(m, uid)) users.add(uid);
    for (const uid of remove) users.delete(uid);
    if (users.size) shares[m.id] = [...users];
    else delete shares[m.id];
  }
  await mod.setSetting("whisperShares", shares);
}

/**
 * Ask the GM which players may read these messages, and store the answer. Resolves to true when something was saved.
 * A box that starts half-checked (only some of the messages are shown to that player) changes nothing until clicked.
 */
export async function openShareDialog(messages) {
  if (!game.user.isGM) return false;
  const secrets = messages.filter((m) => m.id && isSecret(m));
  if (!secrets.length) return ui.notifications.warn(L("Share.NoWhispers")), false;
  const players = game.users.filter((u) => !u.isGM);
  if (!players.length) return ui.notifications.warn(L("Share.NoPlayers")), false;

  const rows = players.map((u) => {
    const hidden = secrets.filter((m) => !seesByDefault(m, u.id));
    const shown = hidden.filter((m) => sharedWith(m.id).includes(u.id)).length;
    const state = !hidden.length ? "own" : !shown ? "off" : shown === hidden.length ? "on" : "mixed";
    const note = state === "own" ? L("Share.AlreadySees") : state === "mixed" ? L("Share.Partly", { shown, total: hidden.length }) : "";
    const attrs = state === "own" ? "checked disabled" : state === "on" ? "checked" : "";
    return `<label class="gct-check-row"><input type="checkbox" name="share" value="${esc(u.id)}" data-state="${state}" ${attrs}> ${esc(u.name)}${note ? ` <span class="gct-dim">(${esc(note)})</span>` : ""}</label>`;
  });

  const change = await formDialog({
    title: L("Share.Title"),
    icon: "fa-solid fa-eye",
    classes: ["gct-share-dialog"],
    content: `<p>${esc(L("Share.Pick", { count: secrets.length }))}</p><div class="gct-share-list">${rows.join("")}</div><p class="hint">${esc(L("Share.Hint"))}</p>`,
    render: (event, dialog) => {
      for (const box of dialog.element.querySelectorAll("input[data-state=mixed]")) box.indeterminate = true;
    },
    ok: {
      action: "share",
      label: L("Share.Apply"),
      icon: "fa-solid fa-eye",
      read: (button) => {
        const boxes = [...button.form.querySelectorAll("input[name=share]:not(:disabled)")].filter((b) => !b.indeterminate);
        return { add: boxes.filter((b) => b.checked).map((b) => b.value), remove: boxes.filter((b) => !b.checked).map((b) => b.value) };
      },
    },
    cancel: { label: L("Cancel") },
  });
  if (!change) return false;
  await updateShares(secrets, change);
  return true;
}
