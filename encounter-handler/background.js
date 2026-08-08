/* Encounter Handler background — registers the context-menu tracker on
   tokens this extension placed (they carry our metadata key). */

import OBR from "https://esm.sh/@owlbear-rodeo/sdk@3";

const NS = "se.filip.encounter-handler";
const MK = `${NS}/token`;

const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="3" r="2" fill="currentColor" stroke="none"/><circle cx="20" cy="8" r="2" fill="currentColor" stroke="none"/><circle cx="4" cy="8" r="2" fill="currentColor" stroke="none"/><path d="M9 14l6-4M9 10l6 4"/></svg>`,
  );

OBR.onReady(() => {
  OBR.contextMenu.create({
    id: `${NS}/tracker`,
    icons: [
      {
        icon: ICON,
        label: "Encounter Tracker",
        filter: {
          every: [{ key: ["metadata", MK, "advId"], value: undefined, operator: "!=" }],
        },
      },
    ],
    embed: {
      url: new URL("contextmenu.html?v=1", import.meta.url).toString(),
      height: 230,
    },
  });
});
