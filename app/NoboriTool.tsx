"use client";

/* eslint-disable @next/next/no-img-element */

import {
  type CSSProperties,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  applyStatePatch,
  createStatePatch,
  type StatePatchOperation,
} from "./statePatch";
import { ConfirmedTextInput } from "./ConfirmedTextInput";

type SceneView = "map" | "roster" | "ban";
type Format = "FT3" | "FT4";
type Side = "left" | "right";
type BanPhase = "initial" | "followup";
type HeroRole = "Tank" | "Damage" | "Support";
type Winner = Side | "none";
type Picker = Side | "none";
type BackgroundMode = "background" | "transparent";
type LineColorMode = "nobori" | "others";
type MapStatus = "upcoming" | "picked" | "played" | "decider" | "banned";
const playerRoles = ["Tank", "DPS", "Support"] as const;
type PlayerRole = (typeof playerRoles)[number];

type LogoAdjust = {
  scale: number;
  offsetX: number;
  offsetY: number;
};

type HeroAdjust = {
  scale: number;
  offsetX: number;
  offsetY: number;
};

type Team = {
  name: string;
  seed: string;
  score: number;
  logoUrl: string;
  logoAdjust: LogoAdjust;
  color: string;
  roster: Player[];
};

type Player = {
  name: string;
  role: PlayerRole;
  favoriteHero: string;
  imageUrl: string;
};

type MapPick = {
  name: string;
  mode: string;
  imageUrl: string;
  status: MapStatus;
  picker: Picker;
  winner: Winner;
  accentEnabled: boolean;
};

type BanPick = {
  heroName: string;
  heroImageUrl: string;
  team: Side;
  heroAdjust: HeroAdjust;
};

type MapBanSet = Record<BanPhase, BanPick>;

type HeroPreset = {
  name: string;
  fileName: string;
  imageUrl: string;
};

type MapPoolEntry = {
  name: string;
  fileName: string;
};

type MapOption = MapPoolEntry & {
  mode: string;
  imageUrl: string;
};

type BanState = {
  selectedMapIndex: number;
  mapBans: MapBanSet[];
  initial?: BanPick[];
  followup?: BanPick[];
};

type NoboriState = {
  matchTitle: string;
  roundName: string;
  format: Format;
  backgroundMode: BackgroundMode;
  backgroundUrl: string;
  noboriLogoEnabled: boolean;
  lineColorMode: LineColorMode;
  otherLineColor: string;
  teams: Record<Side, Team>;
  maps: MapPick[];
  bans: BanState;
};

type StateBundle = {
  state: NoboriState;
  setState: (next: SetStateAction<NoboriState>) => void;
  resetState: () => void;
  ready: boolean;
  sharedSync: SharedSyncStatus;
  actorName: string;
  setActorName: (name: string) => void;
  history: ChangeLogEntry[];
};

type ChangeLogEntry = {
  id: string;
  actor: string;
  at: string;
  action: "change" | "reset";
};

type SyncRole = "control" | "overlay";
type SharedSyncStatus = "checking" | "connected" | "local";

const STORAGE_KEY = "nobori-broadcast-control-v1";
const ACTOR_STORAGE_KEY = "nobori-broadcast-operator";
const CHANNEL_NAME = "nobori-broadcast-control";
const STATE_API_PATH = "/api/state";
const OVERLAY_POLL_INTERVAL_MS = 1000;
const SHARED_SYNC_SETTLE_MS = 10000;
const LEGACY_BACKGROUND = "/assets/nobori-kv-placeholder.png";
const PLACEHOLDER_BACKGROUND = "/assets/nobori-stream-background.png";
const NOBORI_MARK = "/assets/nobori-symbol.png";
const NOBORI_COLOR = "#17bdc1";
const DEFAULT_OTHER_LINE_COLOR = "#ffffff";
const MAX_MAPS = 7;
const PLAYERS_PER_TEAM = 5;
const BANS_PER_MAP = MAX_MAPS;
const banPhases: BanPhase[] = ["initial", "followup"];
const UNSELECTED_MAP_LABEL = "未選択";
const TEAM_LOGO_DIR = "/assets/team-logos";
const HERO_IMAGE_DIR = "/assets/heroes";
const MAP_IMAGE_DIR = "/assets/maps";
const LOCAL_LOGO_MAX_FILE_SIZE = 5 * 1024 * 1024;
const LOCAL_LOGO_MAX_DIMENSION = 512;
const LOCAL_BACKGROUND_MAX_FILE_SIZE = 10 * 1024 * 1024;
const LOCAL_BACKGROUND_MAX_WIDTH = 1920;
const LOCAL_BACKGROUND_MAX_HEIGHT = 1080;
const LOCAL_LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const DEFAULT_LOGO_ADJUST: LogoAdjust = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};
const DEFAULT_HERO_ADJUST: HeroAdjust = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

const teamLogoFiles = [
  "RAViX.png",
  "Konamono_Gaming.png",
  "OZE.png",
  "VARREL_YOUTH.png",
  "AERIX.png",
  "Telomere_AC.png",
  "U.M.A_Seekers.png",
  "Foram.png",
  "RageStar.png",
  "BlessUnion.png",
  "Team_24.png",
  "AIMCORE.png",
  "Platinum_Stuck.png",
  "AnaFururuGaming.png",
  "Killer-Bee.png",
  "腹2.png",
] as const;

const n1TeamLogoFiles = [
  "VARREL_YOUTH.png",
  "Telomere_AC.png",
  "AnaFururuGaming.png",
  "腹2.png",
  "Konamono_Gaming.png",
  "OZE.png",
  "RAViX.png",
  "U.M.A_Seekers.png",
] as const;

const n1TeamLogoFileSet = new Set<string>(n1TeamLogoFiles);

function makeTeamLogoPreset(fileName: string, directory = TEAM_LOGO_DIR) {
  return {
    fileName,
    name: teamNameFromLogoFile(fileName),
    logoUrl: `${directory}/${fileName}`,
  };
}

const season1TeamLogoGroups = [
  {
    label: "N1",
    presets: n1TeamLogoFiles.map((fileName) => makeTeamLogoPreset(fileName)),
  },
  {
    label: "N2",
    presets: teamLogoFiles
      .filter((fileName) => !n1TeamLogoFileSet.has(fileName))
      .map((fileName) => makeTeamLogoPreset(fileName)),
  },
];

const season2TeamLogoGroups = [
  {
    label: "N1",
    files: ["AERIX.png", "Gracesblaze.png", "Pomeranians.png", "Telomere.png", "VarrelYouth.png", "腹2.png"],
  },
  {
    label: "N2A",
    files: ["AIMCORE.png", "BlessUnion.png", "Ragestar.png", "TelomereAC.png", "TheRapid.png", "TwiceAgain.png"],
  },
  {
    label: "N2B",
    files: ["AriseYouth.png", "Dongrees.png", "Dostoevsky.png", "OECU.png", "PlatinumStuck.png", "Whiteラムネ.png"],
  },
].map(({ label, files }) => ({
  label,
  presets: files.map((fileName) =>
    makeTeamLogoPreset(fileName, `${TEAM_LOGO_DIR}/season2/${label}`),
  ),
}));

const season1TeamLogoPresets = season1TeamLogoGroups.flatMap((group) => group.presets);
const season2TeamLogoPresets = season2TeamLogoGroups.flatMap((group) => group.presets);
const teamLogoPresets = [...season2TeamLogoPresets, ...season1TeamLogoPresets];

async function localImageDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
) {
  const bitmap = await createImageBitmap(file);

  try {
    const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Canvas is unavailable");
    }

    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.9);
  } finally {
    bitmap.close();
  }
}

function localLogoDataUrl(file: File) {
  return localImageDataUrl(
    file,
    LOCAL_LOGO_MAX_DIMENSION,
    LOCAL_LOGO_MAX_DIMENSION,
  );
}

function localBackgroundDataUrl(file: File) {
  return localImageDataUrl(
    file,
    LOCAL_BACKGROUND_MAX_WIDTH,
    LOCAL_BACKGROUND_MAX_HEIGHT,
  );
}

const statusLabels: Record<MapStatus, string> = {
  upcoming: "待機",
  picked: "選択",
  played: "終了",
  decider: "決定戦",
  banned: "除外",
};

const roleLabels: Record<PlayerRole, string> = {
  Tank: "TANK",
  DPS: "DPS",
  Support: "SUPPORT",
};

const heroRoleForPlayerRole: Record<PlayerRole, HeroRole> = {
  Tank: "Tank",
  DPS: "Damage",
  Support: "Support",
};

const banPhaseLabels: Record<BanPhase, string> = {
  initial: "INITIAL BAN",
  followup: "FOLLOW-UP BAN",
};

const heroRoleLabels: Record<HeroRole, string> = {
  Tank: "TANK",
  Damage: "DPS",
  Support: "SUPPORT",
};

const heroRoleGroups: { role: HeroRole; heroes: Omit<HeroPreset, "imageUrl">[] }[] = [
  {
    role: "Tank",
    heroes: [
      { name: "D.Va", fileName: "dva_png.png" },
      { name: "D.Mon", fileName: "dmon_png.png" },
      { name: "Domina", fileName: "domina_png.png" },
      { name: "Doomfist", fileName: "doomfist_png.png" },
      { name: "Hazard", fileName: "hazard_png.png" },
      { name: "Junker Queen", fileName: "junker-queen_png.png" },
      { name: "Mauga", fileName: "mauga_png.png" },
      { name: "Orisa", fileName: "orisa_png.png" },
      { name: "Ramattra", fileName: "ramattra_png.png" },
      { name: "Reinhardt", fileName: "reinhardt_png.png" },
      { name: "Roadhog", fileName: "roadhog_png.png" },
      { name: "Sigma", fileName: "sigma_png.png" },
      { name: "Winston", fileName: "winston_png.png" },
      { name: "Wrecking Ball", fileName: "wrecking-ball_png.png" },
      { name: "Zarya", fileName: "zarya_png.png" },
    ],
  },
  {
    role: "Damage",
    heroes: [
      { name: "Shion", fileName: "shion_png.png" },
      { name: "Anran", fileName: "anran_png.png" },
      { name: "Ashe", fileName: "ashe_png.png" },
      { name: "Bastion", fileName: "bastion_png.png" },
      { name: "Cassidy", fileName: "cassidy_png.png" },
      { name: "Echo", fileName: "echo_png.png" },
      { name: "Emre", fileName: "emre_png.png" },
      { name: "Freja", fileName: "freja_png.png" },
      { name: "Genji", fileName: "genji_png.png" },
      { name: "Hanzo", fileName: "hanzo_png.png" },
      { name: "Hudson", fileName: "hudson_png.png" },
      { name: "Junkrat", fileName: "junkrat_png.png" },
      { name: "Mei", fileName: "mei_png.png" },
      { name: "Pharah", fileName: "pharah_png.png" },
      { name: "Reaper", fileName: "reaper_png.png" },
      { name: "Sierra", fileName: "sierra_png.png" },
      { name: "Sojourn", fileName: "sojourn_png.png" },
      { name: "Soldier: 76", fileName: "soldier-76_png.png" },
      { name: "Symmetra", fileName: "symmetra_png.png" },
      { name: "Torbjorn", fileName: "torbjorn_png.png" },
      { name: "Tracer", fileName: "tracer_png.png" },
      { name: "Vendetta", fileName: "vendetta_png.png" },
      { name: "Venture", fileName: "venture_png.png" },
      { name: "Widowmaker", fileName: "widowmaker_png.png" },
    ],
  },
  {
    role: "Support",
    heroes: [
      { name: "Ana", fileName: "ana_png.png" },
      { name: "Baptiste", fileName: "baptiste_png.png" },
      { name: "Brigitte", fileName: "brigitte_png.png" },
      { name: "Doctrine", fileName: "doctrine_png.png" },
      { name: "Illari", fileName: "illari_png.png" },
      { name: "Jetpack Cat", fileName: "jetpack-cat_png.png" },
      { name: "Juno", fileName: "juno_png.png" },
      { name: "Kiriko", fileName: "kiriko_png.png" },
      { name: "Lifeweaver", fileName: "lifeweaver_png.png" },
      { name: "Lucio", fileName: "lucio_png.png" },
      { name: "Mercy", fileName: "mercy_png.png" },
      { name: "Mizuki", fileName: "mizuki_png.png" },
      { name: "Moira", fileName: "moira_png.png" },
      { name: "Sombra", fileName: "sombra_png.png" },
      { name: "Wuyang", fileName: "wuyang_png.png" },
      { name: "Zenyatta", fileName: "zenyatta_png.png" },
    ],
  },
];

const heroGroups = heroRoleGroups.map((group) => ({
  ...group,
  label: heroRoleLabels[group.role],
  heroes: group.heroes.map((hero) => ({
    ...hero,
    imageUrl: `${HERO_IMAGE_DIR}/${hero.fileName}`,
  })),
}));

const heroPresets = heroGroups.flatMap((group) => group.heroes);

function normalizeHeroName(name: string) {
  return name
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleUpperCase("en-US");
}

function findHeroPreset(heroName: string) {
  const normalized = normalizeHeroName(heroName);

  return heroPresets.find((hero) => normalizeHeroName(hero.name) === normalized);
}

function findHeroPresetByImageUrl(imageUrl: string) {
  const normalized = imageUrl.trim();

  return heroPresets.find(
    (hero) => hero.imageUrl === normalized || hero.fileName === normalized,
  );
}

function heroBelongsToRoles(hero: HeroPreset, roles: readonly HeroRole[]) {
  return heroGroups
    .filter((group) => roles.includes(group.role))
    .some((group) =>
      group.heroes.some((groupHero) => groupHero.fileName === hero.fileName),
    );
}

function heroImageForName(heroName: string) {
  return findHeroPreset(heroName)?.imageUrl ?? "";
}

function heroCropClass(heroName: string, imageUrl = "") {
  const hero = findHeroPreset(heroName) ?? findHeroPresetByImageUrl(imageUrl);

  if (hero?.name === "Wrecking Ball") return "hero-crop-full";
  if (hero?.name === "Doctrine") return "hero-crop-upper hero-crop-doctrine";
  if (hero?.name === "Hudson") return "hero-crop-upper hero-crop-hudson";
  return hero?.name === "Mauga"
    ? "hero-crop-upper hero-crop-mauga"
    : "hero-crop-upper";
}

const mapPool: { mode: string; maps: MapPoolEntry[] }[] = [
  {
    mode: "Control",
    maps: [
      { name: "Antarctic Peninsula", fileName: "antarctic-peninsula.png" },
      { name: "Busan", fileName: "busan.png" },
      { name: "Ilios", fileName: "ilios.png" },
      { name: "Lijiang Tower", fileName: "lijiang-tower.png" },
      { name: "Nepal", fileName: "nepal.png" },
      { name: "Oasis", fileName: "oasis.png" },
      { name: "Samoa", fileName: "samoa.png" },
    ],
  },
  {
    mode: "Escort",
    maps: [
      { name: "Circuit Royal", fileName: "circuit-royal.png" },
      { name: "Dorado", fileName: "dorado.png" },
      { name: "Grimsvötn", fileName: "grimsvotn.png" },
      { name: "Havana", fileName: "havana.png" },
      { name: "Junkertown", fileName: "junkertown.png" },
      { name: "Rialto", fileName: "rialto.png" },
      { name: "Route 66", fileName: "route-66.png" },
      { name: "Shambali Monastery", fileName: "shambali-monastery.png" },
      { name: "Watchpoint: Gibraltar", fileName: "watchpoint-gibraltar.png" },
    ],
  },
  {
    mode: "Flashpoint",
    maps: [
      { name: "New Junk City", fileName: "new-junk-city.png" },
      { name: "Suravasa", fileName: "suravasa.png" },
      { name: "Aatlis", fileName: "aatlis.png" },
    ],
  },
  {
    mode: "Hybrid",
    maps: [
      { name: "Blizzard World", fileName: "blizzard-world.png" },
      { name: "Eichenwalde", fileName: "eichenwalde.png" },
      { name: "Hollywood", fileName: "hollywood.png" },
      { name: "King's Row", fileName: "kings-row.png" },
      { name: "Midtown", fileName: "midtown.png" },
      { name: "Neon Junction", fileName: "neon-junction.png" },
      { name: "Numbani", fileName: "numbani.png" },
      { name: "Paraíso", fileName: "paraiso.png" },
    ],
  },
  {
    mode: "Push",
    maps: [
      { name: "Colosseo", fileName: "colosseo.png" },
      { name: "Esperança", fileName: "esperanca.png" },
      { name: "New Queen Street", fileName: "new-queen-street.png" },
      { name: "Runasapi", fileName: "runasapi.png" },
    ],
  },
];

const mapOptions: MapOption[] = mapPool.flatMap(({ mode, maps }) =>
  maps.map((map) => ({
    ...map,
    mode,
    imageUrl: `${MAP_IMAGE_DIR}/${map.fileName}`,
  })),
);

function teamNameFromLogoFile(fileName: string) {
  return fileName.replace(/\.png$/i, "").replaceAll("_", " ");
}

function mapSlotLabel(index: number) {
  const number = index + 1;
  const suffix =
    number === 1 ? "st" : number === 2 ? "nd" : number === 3 ? "rd" : "th";

  return `${number}${suffix}`;
}

function normalizeMapName(name: string | undefined) {
  return name
    ?.trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleUpperCase("en-US");
}

function getMapOption(name: string | undefined) {
  const normalizedName = normalizeMapName(name);

  return mapOptions.find(
    (option) => normalizeMapName(option.name) === normalizedName,
  );
}

function mapImageForName(name: string | undefined) {
  return getMapOption(name)?.imageUrl ?? "";
}

function isMapSelected(map: Pick<MapPick, "name">) {
  return Boolean(getMapOption(map.name));
}

function mapDisplayName(map: Pick<MapPick, "name">, index: number) {
  return isMapSelected(map) ? map.name : mapSlotLabel(index);
}

function mapEditorTitle(map: Pick<MapPick, "name">) {
  return isMapSelected(map) ? map.name : UNSELECTED_MAP_LABEL;
}

const sideLabels: Record<Side, string> = {
  left: "LEFT TEAM",
  right: "RIGHT TEAM",
};

const defaultRosterLeft: Player[] = [
  { name: "AKARI", role: "Tank", favoriteHero: "", imageUrl: "" },
  { name: "RAY", role: "DPS", favoriteHero: "", imageUrl: "" },
  { name: "MIZU", role: "DPS", favoriteHero: "", imageUrl: "" },
  { name: "YUKI", role: "Support", favoriteHero: "", imageUrl: "" },
  { name: "NOVA", role: "Support", favoriteHero: "", imageUrl: "" },
];

const defaultRosterRight: Player[] = [
  { name: "SORA", role: "Tank", favoriteHero: "", imageUrl: "" },
  { name: "ZEN", role: "DPS", favoriteHero: "", imageUrl: "" },
  { name: "LUNA", role: "DPS", favoriteHero: "", imageUrl: "" },
  { name: "HAL", role: "Support", favoriteHero: "", imageUrl: "" },
  { name: "RIO", role: "Support", favoriteHero: "", imageUrl: "" },
];

const defaultMaps: MapPick[] = [
  {
    name: "Lijiang Tower",
    mode: "Control",
    imageUrl: mapImageForName("Lijiang Tower"),
    status: "picked",
    picker: "left",
    winner: "left",
    accentEnabled: true,
  },
  {
    name: "King's Row",
    mode: "Hybrid",
    imageUrl: mapImageForName("King's Row"),
    status: "picked",
    picker: "right",
    winner: "none",
    accentEnabled: true,
  },
  {
    name: "",
    mode: "",
    imageUrl: "",
    status: "upcoming",
    picker: "none",
    winner: "none",
    accentEnabled: false,
  },
  {
    name: "",
    mode: "",
    imageUrl: "",
    status: "upcoming",
    picker: "none",
    winner: "none",
    accentEnabled: false,
  },
  {
    name: "",
    mode: "",
    imageUrl: "",
    status: "upcoming",
    picker: "none",
    winner: "none",
    accentEnabled: false,
  },
  {
    name: "",
    mode: "",
    imageUrl: "",
    status: "upcoming",
    picker: "none",
    winner: "none",
    accentEnabled: false,
  },
  {
    name: "",
    mode: "",
    imageUrl: "",
    status: "upcoming",
    picker: "none",
    winner: "none",
    accentEnabled: false,
  },
];

function oppositeSide(side: Side): Side {
  return side === "left" ? "right" : "left";
}

function makeBanPick(team: Side, heroName = "", heroImageUrl = ""): BanPick {
  return {
    heroName,
    heroImageUrl: heroImageUrl || heroImageForName(heroName),
    team,
    heroAdjust: { ...DEFAULT_HERO_ADJUST },
  };
}

function makeMapBanSet(
  initialTeam: Side = "left",
  initialHeroName = "",
  followupHeroName = "",
): MapBanSet {
  return {
    initial: makeBanPick(initialTeam, initialHeroName),
    followup: makeBanPick(oppositeSide(initialTeam), followupHeroName),
  };
}

const defaultMapBans: MapBanSet[] = [
  makeMapBanSet("left", "Ana", "Tracer"),
  makeMapBanSet("right", "Lucio", "Mauga"),
  makeMapBanSet(),
  makeMapBanSet(),
  makeMapBanSet(),
  makeMapBanSet(),
  makeMapBanSet(),
];

const defaultState: NoboriState = {
  matchTitle: "NOBORI CUP",
  roundName: "GRAND FINAL",
  format: "FT3",
  backgroundMode: "background",
  backgroundUrl: PLACEHOLDER_BACKGROUND,
  noboriLogoEnabled: true,
  lineColorMode: "nobori",
  otherLineColor: DEFAULT_OTHER_LINE_COLOR,
  teams: {
    left: {
      name: "TEAM ASCEND",
      seed: "SEED 1",
      score: 1,
      logoUrl: "",
      logoAdjust: DEFAULT_LOGO_ADJUST,
      color: NOBORI_COLOR,
      roster: defaultRosterLeft,
    },
    right: {
      name: "TEAM CREST",
      seed: "SEED 2",
      score: 0,
      logoUrl: "",
      logoAdjust: DEFAULT_LOGO_ADJUST,
      color: "#c01679",
      roster: defaultRosterRight,
    },
  },
  maps: defaultMaps,
  bans: {
    selectedMapIndex: 1,
    mapBans: defaultMapBans,
  },
};

function cloneDefaultState(): NoboriState {
  return JSON.parse(JSON.stringify(defaultState)) as NoboriState;
}

function isPlayerRole(role: unknown): role is PlayerRole {
  return playerRoles.includes(role as PlayerRole);
}

function normalizeRoster(roster: Partial<Player>[] | undefined, fallback: Player[]) {
  return Array.from({ length: PLAYERS_PER_TEAM }, (_, index) => {
    const fallbackPlayer = fallback[index];
    const inputPlayer = roster?.[index] ?? {};
    const inputImageUrl =
      typeof inputPlayer.imageUrl === "string"
        ? inputPlayer.imageUrl
        : fallbackPlayer.imageUrl;
    const imageHero = findHeroPresetByImageUrl(inputImageUrl);
    const favoriteHero =
      typeof inputPlayer.favoriteHero === "string"
        ? inputPlayer.favoriteHero
        : imageHero?.name ?? fallbackPlayer.favoriteHero;

    return {
      ...fallbackPlayer,
      ...inputPlayer,
      role: isPlayerRole(inputPlayer.role) ? inputPlayer.role : fallbackPlayer.role,
      favoriteHero,
      imageUrl: inputImageUrl || heroImageForName(favoriteHero),
    };
  }) as Player[];
}

function normalizeMaps(maps: Partial<MapPick>[] | undefined) {
  return Array.from({ length: MAX_MAPS }, (_, index) => {
    const inputMap = maps?.[index] ?? {};
    const explicitUnselected =
      typeof inputMap.name === "string" && inputMap.name.trim() === "";
    const selectedMap =
      explicitUnselected
        ? undefined
        : getMapOption(inputMap.name) ?? getMapOption(defaultMaps[index].name);
    const selected = Boolean(selectedMap);
    const accentEnabled =
      selected && typeof inputMap.accentEnabled === "boolean"
        ? inputMap.accentEnabled
        : selected && defaultMaps[index].accentEnabled;
    const imageUrl =
      selected && typeof inputMap.imageUrl === "string" && inputMap.imageUrl.trim()
        ? inputMap.imageUrl
        : selectedMap?.imageUrl ?? "";

    return {
      ...defaultMaps[index],
      ...inputMap,
      accentEnabled,
      name: selectedMap?.name ?? "",
      mode: selectedMap?.mode ?? "",
      imageUrl,
      ...(selected
        ? {}
        : {
            imageUrl: "",
            status: "upcoming" as MapStatus,
            picker: "none" as Picker,
            winner: "none" as Winner,
          }),
    };
  }) as MapPick[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object");
}

function hasBanContent(input: unknown) {
  if (!isRecord(input)) return false;

  return (
    (typeof input.heroName === "string" && input.heroName.trim() !== "") ||
    (typeof input.heroImageUrl === "string" && input.heroImageUrl.trim() !== "")
  );
}

function normalizeBanPick(
  input: unknown,
  fallback: BanPick,
  forcedTeam?: Side,
): BanPick {
  const value = isRecord(input) ? (input as Partial<BanPick>) : {};
  const team =
    forcedTeam ??
    (value.team === "right" || value.team === "left" ? value.team : fallback.team);
  const heroName =
    typeof value.heroName === "string" ? value.heroName : fallback.heroName;
  const inputImageUrl =
    typeof value.heroImageUrl === "string" ? value.heroImageUrl : "";

  return {
    heroName,
    heroImageUrl: inputImageUrl || heroImageForName(heroName) || fallback.heroImageUrl,
    team,
    heroAdjust: normalizeHeroAdjust(value.heroAdjust ?? fallback.heroAdjust),
  };
}

function normalizePhaseBanPick(
  input: unknown,
  fallback: BanPick,
  forcedTeam?: Side,
) {
  if (isRecord(input) && ("left" in input || "right" in input)) {
    const preferredSide = forcedTeam ?? fallback.team;
    const fallbackSide = oppositeSide(preferredSide);
    const preferredPick = input[preferredSide];
    const fallbackPick = input[fallbackSide];
    const selectedSide = hasBanContent(preferredPick)
      ? preferredSide
      : hasBanContent(fallbackPick)
        ? fallbackSide
        : preferredSide;
    const selectedInput = input[selectedSide];

    return normalizeBanPick(selectedInput, fallback, forcedTeam ?? selectedSide);
  }

  return normalizeBanPick(input, fallback, forcedTeam);
}

function normalizeMapBanSet(input: unknown, fallback: MapBanSet): MapBanSet {
  const value = isRecord(input) ? input : {};
  const initial = normalizePhaseBanPick(value.initial, fallback.initial);
  const followupTeam = oppositeSide(initial.team);

  return {
    initial,
    followup: normalizePhaseBanPick(
      value.followup,
      { ...fallback.followup, team: followupTeam },
      followupTeam,
    ),
  };
}

function applyLegacyBanPick(
  mapBanSet: MapBanSet,
  phase: BanPhase,
  input: unknown,
) {
  if (!input || typeof input !== "object") return mapBanSet;

  const legacyPick = input as Partial<BanPick>;
  const side: Side = legacyPick.team === "right" ? "right" : "left";

  return {
    ...mapBanSet,
    [phase]: normalizeBanPick(legacyPick, mapBanSet[phase], side),
  };
}

function normalizeMapBans(input?: Partial<BanState>) {
  const source = Array.isArray(input?.mapBans) ? input.mapBans : [];

  return Array.from({ length: BANS_PER_MAP }, (_, index) => {
    const fallbackSet = defaultMapBans[index];
    const inputSet = source[index] as unknown;
    const looksLikeMapBanSet =
      inputSet &&
      typeof inputSet === "object" &&
      ("initial" in inputSet || "followup" in inputSet);

    if (looksLikeMapBanSet) {
      return normalizeMapBanSet(inputSet, fallbackSet);
    }

    const withLegacyMapBan = applyLegacyBanPick(
      normalizeMapBanSet(undefined, fallbackSet),
      "initial",
      inputSet,
    );
    const withLegacyInitial = applyLegacyBanPick(
      withLegacyMapBan,
      "initial",
      input?.initial?.[index],
    );
    const withLegacyFollowup = applyLegacyBanPick(
      withLegacyInitial,
      "followup",
      input?.followup?.[index],
    );

    return {
      initial: withLegacyInitial.initial,
      followup: {
        ...withLegacyFollowup.followup,
        team: oppositeSide(withLegacyInitial.initial.team),
      },
    };
  }) as MapBanSet[];
}

function safeRangeNumber(value: unknown, fallback: number, min: number, max: number) {
  const parsed = typeof value === "number" ? value : Number(value);

  if (!Number.isFinite(parsed)) return fallback;

  return Math.min(max, Math.max(min, parsed));
}

function normalizeLogoAdjust(input?: Partial<LogoAdjust>): LogoAdjust {
  return {
    scale: safeRangeNumber(input?.scale, DEFAULT_LOGO_ADJUST.scale, 0.4, 2.5),
    offsetX: safeRangeNumber(input?.offsetX, DEFAULT_LOGO_ADJUST.offsetX, -50, 50),
    offsetY: safeRangeNumber(input?.offsetY, DEFAULT_LOGO_ADJUST.offsetY, -50, 50),
  };
}

function normalizeHeroAdjust(input?: Partial<HeroAdjust>): HeroAdjust {
  return {
    scale: safeRangeNumber(input?.scale, DEFAULT_HERO_ADJUST.scale, 0.45, 2.5),
    offsetX: safeRangeNumber(input?.offsetX, DEFAULT_HERO_ADJUST.offsetX, -80, 80),
    offsetY: safeRangeNumber(input?.offsetY, DEFAULT_HERO_ADJUST.offsetY, -100, 100),
  };
}

function normalizeState(input?: Partial<NoboriState>): NoboriState {
  const base = cloneDefaultState();
  const next = { ...base, ...(input ?? {}) };
  const inputTeams = input?.teams;

  if (!next.backgroundUrl || next.backgroundUrl === LEGACY_BACKGROUND) {
    next.backgroundUrl = PLACEHOLDER_BACKGROUND;
  }

  next.noboriLogoEnabled = input?.noboriLogoEnabled !== false;
  next.lineColorMode = input?.lineColorMode === "others" ? "others" : "nobori";
  next.otherLineColor =
    typeof input?.otherLineColor === "string"
      ? input.otherLineColor
      : DEFAULT_OTHER_LINE_COLOR;

  next.teams = {
    left: {
      ...base.teams.left,
      ...(inputTeams?.left ?? {}),
      logoAdjust: normalizeLogoAdjust(inputTeams?.left?.logoAdjust),
      roster: normalizeRoster(inputTeams?.left?.roster, defaultRosterLeft),
    },
    right: {
      ...base.teams.right,
      ...(inputTeams?.right ?? {}),
      logoAdjust: normalizeLogoAdjust(inputTeams?.right?.logoAdjust),
      roster: normalizeRoster(inputTeams?.right?.roster, defaultRosterRight),
    },
  };

  next.maps = normalizeMaps(input?.maps);
  next.bans = {
    selectedMapIndex: Math.min(
      MAX_MAPS - 1,
      Math.max(0, input?.bans?.selectedMapIndex ?? base.bans.selectedMapIndex),
    ),
    mapBans: normalizeMapBans(input?.bans),
  };

  return next as NoboriState;
}

function serializeState(state: NoboriState) {
  return JSON.stringify(normalizeState(state));
}

function normalizeRoomName(value: string) {
  return value.toLowerCase() === "others" ? "others" : "main";
}

function roomStorageKey(room: string) {
  return `${STORAGE_KEY}:${normalizeRoomName(room)}`;
}

function currentRoom() {
  try {
    return normalizeRoomName(
      new URLSearchParams(window.location.search).get("room") || "main",
    );
  } catch {
    return "main";
  }
}

function stateApiUrl(room: string, since?: string, history = false) {
  const params = new URLSearchParams({ room });
  if (since) params.set("since", since);
  if (history) params.set("history", "1");
  return `${STATE_API_PATH}?${params.toString()}`;
}

async function fetchSharedState(
  room: string,
  signal?: AbortSignal,
  since?: string,
  history = false,
) {
  const response = await fetch(stateApiUrl(room, since, history), {
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw new Error(`State sync failed: ${response.status}`);
  }

  return (await response.json()) as {
    configured: boolean;
    state: unknown | null;
    updatedAt?: string | null;
    unchanged?: boolean;
    history?: ChangeLogEntry[];
  };
}

async function publishSharedState(
  room: string,
  state: NoboriState,
  actor: string,
  action: "initialize" | "reset",
) {
  const response = await fetch(stateApiUrl(room, undefined, true), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ state: normalizeState(state), actor, action }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`State publish failed: ${response.status}`);
  }

  return (await response.json()) as {
    configured: boolean;
    ok?: boolean;
    state?: unknown;
    updatedAt?: string;
    history?: ChangeLogEntry[];
  };
}

async function publishSharedPatch(
  room: string,
  patch: StatePatchOperation[],
  actor: string,
) {
  const response = await fetch(stateApiUrl(room, undefined, true), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ patch, actor }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`State patch failed: ${response.status}`);
  }

  return (await response.json()) as {
    configured: boolean;
    ok?: boolean;
    state?: unknown;
    updatedAt?: string;
    history?: ChangeLogEntry[];
  };
}

function useNoboriState({ role = "control" }: { role?: SyncRole } = {}): StateBundle {
  const [state, setInternalState] = useState<NoboriState>(() =>
    cloneDefaultState(),
  );
  const [ready, setReady] = useState(false);
  const [sharedSync, setSharedSync] = useState<SharedSyncStatus>("checking");
  const [actorName, setInternalActorName] = useState("");
  const [history, setHistory] = useState<ChangeLogEntry[]>([]);
  const actorRef = useRef("");
  const fallbackActorRef = useRef("");
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lastSerializedRef = useRef("");
  const pendingBroadcastRef = useRef<{
    serialized: string;
    expiresAt: number;
  } | null>(null);
  const sourceId = useId();
  const roomRef = useRef("main");
  const sharedUpdatedAtRef = useRef("");
  const sharedStateRef = useRef<NoboriState | null>(null);
  const currentStateRef = useRef(state);
  const publishQueueRef = useRef<Promise<void>>(Promise.resolve());

  const applyIncomingState = useCallback((incoming: unknown) => {
    const normalized = normalizeState(incoming as Partial<NoboriState>);
    const serialized = serializeState(normalized);

    if (serialized === lastSerializedRef.current) return;

    lastSerializedRef.current = serialized;
    currentStateRef.current = normalized;
    setInternalState(normalized);
  }, []);

  useEffect(() => {
    const abortController = new AbortController();
    let hydratedState = cloneDefaultState();
    const room = currentRoom();
    const storageKey = roomStorageKey(room);
    roomRef.current = room;

    if (role === "control") {
      fallbackActorRef.current = `端末 ${crypto.randomUUID().slice(0, 8)}`;
      let actor = fallbackActorRef.current;
      try {
        actor = window.localStorage.getItem(ACTOR_STORAGE_KEY) || actor;
        window.localStorage.setItem(ACTOR_STORAGE_KEY, actor);
      } catch {
        // 保存が拒否された場合も、このページ内では端末名で識別する。
      }
      actorRef.current = actor;
      setInternalActorName(actor);
    }

    try {
      const stored =
        window.localStorage.getItem(storageKey) ??
        (room === "main" ? window.localStorage.getItem(STORAGE_KEY) : null);
      if (stored) {
        hydratedState = normalizeState(JSON.parse(stored));
        applyIncomingState(hydratedState);
      }
    } catch {
      const reset = cloneDefaultState();
      hydratedState = reset;
      lastSerializedRef.current = serializeState(reset);
      currentStateRef.current = reset;
      setInternalState(reset);
    } finally {
      setReady(true);
    }

    if (role === "control") {
      fetchSharedState(roomRef.current, abortController.signal, undefined, true)
        .then((payload) => {
          if (payload.history) setHistory(payload.history);
          setSharedSync(payload.configured ? "connected" : "local");
          sharedUpdatedAtRef.current = payload.updatedAt ?? "";
          if (payload.state) {
            const incoming = normalizeState(payload.state as Partial<NoboriState>);
            sharedStateRef.current = incoming;
            applyIncomingState(incoming);
            return;
          }

          if (payload.configured) {
            void publishSharedState(roomRef.current, hydratedState, actorRef.current, "initialize").then(
              (published) => {
                if (published.history) setHistory(published.history);
                if (!published.state) return;
                const publishedState = normalizeState(
                  published.state as Partial<NoboriState>,
                );
                const pendingPatch = createStatePatch(
                  hydratedState,
                  currentStateRef.current,
                );
                sharedUpdatedAtRef.current = published.updatedAt ?? "";
                sharedStateRef.current = publishedState;

                if (pendingPatch.length > 0) {
                  const merged = normalizeState(
                    applyStatePatch(publishedState, pendingPatch),
                  );
                  lastSerializedRef.current = serializeState(publishedState);
                  currentStateRef.current = merged;
                  setInternalState(merged);
                }
              },
            );
          }
        })
        .catch(() => setSharedSync("local"));
    }

    const nextChannel =
      "BroadcastChannel" in window
        ? new BroadcastChannel(`${CHANNEL_NAME}:${room}`)
        : null;
    channelRef.current = nextChannel;

    if (nextChannel) {
      nextChannel.onmessage = (event: MessageEvent) => {
        if (event.data?.source === sourceId) return;
        if (event.data?.type === "state") {
          const incoming = normalizeState(event.data.state);

          if (role === "overlay") {
            pendingBroadcastRef.current = {
              serialized: serializeState(incoming),
              expiresAt: Date.now() + SHARED_SYNC_SETTLE_MS,
            };
          }

          applyIncomingState(incoming);
        }
        if (event.data?.type === "reset") {
          const reset = cloneDefaultState();
          lastSerializedRef.current = serializeState(reset);
          currentStateRef.current = reset;
          setInternalState(reset);
        }
      };
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      try {
        applyIncomingState(JSON.parse(event.newValue));
      } catch {
        const reset = cloneDefaultState();
        lastSerializedRef.current = serializeState(reset);
        currentStateRef.current = reset;
        setInternalState(reset);
      }
    };

    window.addEventListener("storage", onStorage);

    return () => {
      abortController.abort();
      nextChannel?.close();
      channelRef.current = null;
      window.removeEventListener("storage", onStorage);
    };
  }, [applyIncomingState, role, sourceId]);

  useEffect(() => {
    const abortController = new AbortController();
    let active = true;

    const pollSharedState = async () => {
      try {
        const payload = await fetchSharedState(
          roomRef.current,
          abortController.signal,
          sharedUpdatedAtRef.current,
          role === "control",
        );
        if (!active) return;
        if (payload.history) setHistory(payload.history);
        setSharedSync(payload.configured ? "connected" : "local");
        sharedUpdatedAtRef.current = payload.updatedAt ?? "";
        if (payload.state) {
          const incoming = normalizeState(
            payload.state as Partial<NoboriState>,
          );
          const incomingSerialized = serializeState(incoming);
          const pendingBroadcast = pendingBroadcastRef.current;

          if (pendingBroadcast) {
            if (incomingSerialized === pendingBroadcast.serialized) {
              pendingBroadcastRef.current = null;
            } else if (Date.now() < pendingBroadcast.expiresAt) {
              return;
            } else {
              pendingBroadcastRef.current = null;
            }
          }

          if (role === "control" && sharedStateRef.current) {
            const localPatch = createStatePatch(
              sharedStateRef.current,
              currentStateRef.current,
            );
            sharedStateRef.current = incoming;

            if (localPatch.length > 0) {
              const merged = normalizeState(
                applyStatePatch(incoming, localPatch),
              );
              lastSerializedRef.current = serializeState(incoming);
              currentStateRef.current = merged;
              setInternalState(merged);
              return;
            }
          } else if (role === "control") {
            sharedStateRef.current = incoming;
          }

          applyIncomingState(incoming);
        }
      } catch {
        if (active) setSharedSync("local");
      }
    };

    void pollSharedState();
    const timer = window.setInterval(
      pollSharedState,
      OVERLAY_POLL_INTERVAL_MS,
    );

    return () => {
      active = false;
      abortController.abort();
      window.clearInterval(timer);
    };
  }, [applyIncomingState, role]);

  useEffect(() => {
    if (!ready) return;
    if (role === "control" && sharedSync === "checking") return;

    const normalized = normalizeState(state);
    const serialized = serializeState(normalized);

    if (serialized === lastSerializedRef.current) return;

    lastSerializedRef.current = serialized;

    try {
      window.localStorage.setItem(roomStorageKey(roomRef.current), serialized);
    } catch {
      // OBSや一部ブラウザ環境で保存が拒否されても画面操作は止めない。
    }

    channelRef.current?.postMessage({
      type: "state",
      source: sourceId,
      state: normalized,
    });

    if (role === "control") {
      const publishTimer = window.setTimeout(() => {
        publishQueueRef.current = publishQueueRef.current
          .catch(() => undefined)
          .then(async () => {
            const base = sharedStateRef.current;
            if (!base) return;

            const localState = currentStateRef.current;
            const patch = createStatePatch(base, localState);
            if (patch.length === 0) return;

            const payload = await publishSharedPatch(roomRef.current, patch, actorRef.current);
            if (payload.history) setHistory(payload.history);
            setSharedSync(payload.configured ? "connected" : "local");
            if (!payload.state) return;

            const publishedState = normalizeState(
              payload.state as Partial<NoboriState>,
            );
            const pendingPatch = createStatePatch(
              localState,
              currentStateRef.current,
            );
            sharedUpdatedAtRef.current = payload.updatedAt ?? "";
            sharedStateRef.current = publishedState;

            if (pendingPatch.length > 0) {
              const merged = normalizeState(
                applyStatePatch(publishedState, pendingPatch),
              );
              lastSerializedRef.current = serializeState(publishedState);
              currentStateRef.current = merged;
              setInternalState(merged);
            } else {
              applyIncomingState(publishedState);
            }
          })
          .catch(() => setSharedSync("local"));
      }, 250);

      return () => window.clearTimeout(publishTimer);
    }
  }, [applyIncomingState, ready, role, sharedSync, sourceId, state]);

  const setState = useCallback((next: SetStateAction<NoboriState>) => {
    setInternalState((previous) => {
      const normalized = normalizeState(
        typeof next === "function"
          ? (next as (value: NoboriState) => NoboriState)(previous)
          : next,
      );
      currentStateRef.current = normalized;
      return normalized;
    });
  }, []);

  const resetState = useCallback(() => {
    const reset = cloneDefaultState();
    const serialized = serializeState(reset);

    lastSerializedRef.current = serialized;
    currentStateRef.current = reset;
    setInternalState(reset);

    try {
      window.localStorage.setItem(roomStorageKey(roomRef.current), serialized);
    } catch {
      // 保存できない環境でもリセット表示自体は反映する。
    }

    channelRef.current?.postMessage({
      type: "reset",
      source: sourceId,
    });
    if (role === "control") {
      publishSharedState(roomRef.current, reset, actorRef.current, "reset")
        .then((payload) => {
          if (payload.history) setHistory(payload.history);
          setSharedSync(payload.configured ? "connected" : "local");
          if (!payload.state) return;
          sharedUpdatedAtRef.current = payload.updatedAt ?? "";
          sharedStateRef.current = normalizeState(
            payload.state as Partial<NoboriState>,
          );
        })
        .catch(() => setSharedSync("local"));
    }
  }, [role, sourceId]);

  const setActorName = useCallback((name: string) => {
    const next = name.slice(0, 40);
    setInternalActorName(next);
    actorRef.current = next.trim() || fallbackActorRef.current;
    try {
      window.localStorage.setItem(ACTOR_STORAGE_KEY, actorRef.current);
    } catch {
      // 操作名の保存が拒否されても変更操作は続けられる。
    }
  }, []);

  return { state, setState, resetState, ready, sharedSync, actorName, setActorName, history };
}

function getMaxMaps(format: Format) {
  return format === "FT4" ? 7 : 5;
}

function initials(name: string) {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("");

  return (letters || "NB").toUpperCase();
}

function safeNumber(value: string) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function teamName(state: NoboriState, side: Side | "none") {
  if (side === "none") return "AUTO";
  return state.teams[side].name;
}

function teamColor(state: NoboriState, side: Side) {
  return state.teams[side].color;
}

function lineColor(state: NoboriState) {
  if (
    state.lineColorMode === "others" &&
    /^#[0-9a-f]{6}$/i.test(state.otherLineColor)
  ) {
    return state.otherLineColor;
  }

  return NOBORI_COLOR;
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function Section({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  return (
    <section className="control-section">
      <div className="section-heading">
        {eyebrow ? <span>{eyebrow}</span> : null}
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function logoAdjustStyle(adjust: LogoAdjust): CSSProperties {
  return {
    "--logo-scale": adjust.scale,
    "--logo-offset-x": `${adjust.offsetX}%`,
    "--logo-offset-y": `${adjust.offsetY}%`,
  } as CSSProperties;
}

function heroAdjustStyle(adjust: HeroAdjust): CSSProperties {
  return {
    "--hero-scale": adjust.scale,
    "--hero-offset-x": `${adjust.offsetX}%`,
    "--hero-offset-y": `${adjust.offsetY}%`,
  } as CSSProperties;
}

function IconImage({
  src,
  label,
  className = "",
  logoAdjust,
}: {
  src: string;
  label: string;
  className?: string;
  logoAdjust?: LogoAdjust;
}) {
  const style = logoAdjust ? logoAdjustStyle(logoAdjust) : undefined;

  if (src.trim()) {
    return (
      <span className={`image-shell ${className}`} style={style}>
        <img src={src} alt="" />
      </span>
    );
  }

  return (
    <span className={`image-shell image-fallback ${className}`} style={style}>
      {initials(label)}
    </span>
  );
}

function HeroSelect({
  value,
  ariaLabel,
  placeholder = "未選択",
  allowedRoles,
  onChange,
}: {
  value: string;
  ariaLabel: string;
  placeholder?: string;
  allowedRoles?: readonly HeroRole[];
  onChange: (hero: HeroPreset | null) => void;
}) {
  const selectedHero = findHeroPreset(value) ?? findHeroPresetByImageUrl(value);
  const visibleGroups = allowedRoles?.length
    ? heroGroups.filter((group) => allowedRoles.includes(group.role))
    : heroGroups;
  const visibleHero = selectedHero
    ? heroBelongsToRoles(selectedHero, visibleGroups.map((group) => group.role))
      ? selectedHero
      : undefined
    : undefined;

  return (
    <select
      aria-label={ariaLabel}
      value={visibleHero?.name ?? ""}
      onChange={(event) => {
        const hero = findHeroPreset(event.target.value);
        onChange(hero ?? null);
      }}
    >
      <option value="">{placeholder}</option>
      {visibleGroups.map((group) => (
        <optgroup key={group.role} label={group.label}>
          {group.heroes.map((hero) => (
            <option key={hero.fileName} value={hero.name}>
              {hero.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function ScoreStepper({
  side,
  team,
  onChange,
}: {
  side: Side;
  team: Team;
  onChange: (score: number) => void;
}) {
  const teamLabel = team.name.trim() || (side === "left" ? "LEFT TEAM" : "RIGHT TEAM");

  return (
    <div className={`global-score-team ${side}`}>
      <span className="global-score-name" title={teamLabel}>
        {teamLabel}
      </span>
      <div className="score-stepper">
        <button
          type="button"
          aria-label={`${teamLabel}のスコアを1減らす`}
          disabled={team.score <= 0}
          onClick={() => onChange(Math.max(0, team.score - 1))}
        >
          −
        </button>
        <input
          type="number"
          min="0"
          aria-label={`${teamLabel}のスコア`}
          value={team.score}
          onChange={(event) => onChange(safeNumber(event.target.value))}
        />
        <button
          type="button"
          aria-label={`${teamLabel}のスコアを1増やす`}
          onClick={() => onChange(team.score + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

function AdminPage() {
  const { state, setState, resetState, ready, sharedSync, actorName, setActorName, history } = useNoboriState({
    role: "control",
  });
  const [adminTab, setAdminTab] = useState<"match" | "maps" | "roster" | "ban">(
    "match",
  );
  const [preview, setPreview] = useState<SceneView>("map");
  const [origin, setOrigin] = useState("http://localhost:3000");
  const [room, setRoom] = useState("main");
  const [logoUploadErrors, setLogoUploadErrors] = useState<Record<Side, string>>({
    left: "",
    right: "",
  });
  const [backgroundUploadError, setBackgroundUploadError] = useState("");
  const visibleMapCount = getMaxMaps(state.format);
  const visibleMaps = state.maps.slice(0, visibleMapCount);
  const usesLocalBackground = state.backgroundUrl.startsWith("data:image/");

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      setOrigin(window.location.origin);
      const activeRoom = currentRoom();
      setRoom(activeRoom);
    });

    return () => window.cancelAnimationFrame(frameId);
  }, []);

  const obsPath = (
    view: SceneView,
    options: { preview?: boolean; transparent?: boolean } = {},
  ) => {
    const params = new URLSearchParams({ room });
    if (options.preview) params.set("preview", "1");
    if (options.transparent) params.set("transparent", "1");
    return `/obs/${view}?${params.toString()}`;
  };

  const switchRoom = (nextRoom: "main" | "others") => {
    if (nextRoom === room) return;
    const url = new URL(window.location.href);
    url.search = new URLSearchParams({ room: nextRoom }).toString();
    url.hash = "";
    window.location.assign(url.toString());
  };

  const resetCurrentRoom = () => {
    if (
      !window.confirm(
        `ルーム「${room === "others" ? "Others" : "NOBORI"}」の設定をすべて初期状態に戻します。よろしいですか？`,
      )
    ) {
      return;
    }

    resetState();
  };

  const updateTeam = (side: Side, patch: Partial<Team>) => {
    setState((previous) => ({
      ...previous,
      teams: {
        ...previous.teams,
        [side]: { ...previous.teams[side], ...patch },
      },
    }));
  };

  const updateBackgroundFromFile = async (file: File) => {
    if (!LOCAL_LOGO_TYPES.has(file.type)) {
      setBackgroundUploadError("PNG、JPEG、WebP画像を選択してください。");
      return;
    }

    if (file.size > LOCAL_BACKGROUND_MAX_FILE_SIZE) {
      setBackgroundUploadError("画像サイズは10MB以下にしてください。");
      return;
    }

    try {
      const backgroundUrl = await localBackgroundDataUrl(file);
      setState((previous) => ({
        ...previous,
        backgroundMode: "background",
        backgroundUrl,
      }));
      setBackgroundUploadError("");
    } catch {
      setBackgroundUploadError(
        "画像を読み込めませんでした。別の画像をお試しください。",
      );
    }
  };

  const updateTeamLogoFromFile = async (side: Side, file: File) => {
    if (!LOCAL_LOGO_TYPES.has(file.type)) {
      setLogoUploadErrors((previous) => ({
        ...previous,
        [side]: "PNG、JPEG、WebP画像を選択してください。",
      }));
      return;
    }

    if (file.size > LOCAL_LOGO_MAX_FILE_SIZE) {
      setLogoUploadErrors((previous) => ({
        ...previous,
        [side]: "画像サイズは5MB以下にしてください。",
      }));
      return;
    }

    try {
      const logoUrl = await localLogoDataUrl(file);
      updateTeam(side, { logoUrl, logoAdjust: DEFAULT_LOGO_ADJUST });
      setLogoUploadErrors((previous) => ({ ...previous, [side]: "" }));
    } catch {
      setLogoUploadErrors((previous) => ({
        ...previous,
        [side]: "画像を読み込めませんでした。別の画像をお試しください。",
      }));
    }
  };

  const updateTeamLogoAdjust = (side: Side, patch: Partial<LogoAdjust>) => {
    setState((previous) => ({
      ...previous,
      teams: {
        ...previous.teams,
        [side]: {
          ...previous.teams[side],
          logoAdjust: normalizeLogoAdjust({
            ...previous.teams[side].logoAdjust,
            ...patch,
          }),
        },
      },
    }));
  };

  const updateRoster = (side: Side, index: number, patch: Partial<Player>) => {
    setState((previous) => ({
      ...previous,
      teams: {
        ...previous.teams,
        [side]: {
          ...previous.teams[side],
          roster: previous.teams[side].roster.map((player, playerIndex) =>
            playerIndex === index ? { ...player, ...patch } : player,
          ),
        },
      },
    }));
  };

  const updateMap = (index: number, patch: Partial<MapPick>) => {
    setState((previous) => ({
      ...previous,
      maps: previous.maps.map((map, mapIndex) =>
        mapIndex === index ? { ...map, ...patch } : map,
      ),
    }));
  };

  const updateMapBan = (
    index: number,
    phase: BanPhase,
    patch: Partial<BanPick>,
  ) => {
    setState((previous) => ({
      ...previous,
      bans: {
        ...previous.bans,
        mapBans: previous.bans.mapBans.map((mapBanSet, pickIndex) => {
          if (pickIndex !== index) return mapBanSet;

          return {
            ...mapBanSet,
            [phase]: {
              ...mapBanSet[phase],
              ...patch,
            },
          };
        }),
      },
    }));
  };

  const updateBanHeroAdjust = (
    index: number,
    phase: BanPhase,
    patch: Partial<HeroAdjust>,
  ) => {
    setState((previous) => ({
      ...previous,
      bans: {
        ...previous.bans,
        mapBans: previous.bans.mapBans.map((mapBanSet, pickIndex) => {
          if (pickIndex !== index) return mapBanSet;

          return {
            ...mapBanSet,
            [phase]: {
              ...mapBanSet[phase],
              heroAdjust: normalizeHeroAdjust({
                ...mapBanSet[phase].heroAdjust,
                ...patch,
              }),
            },
          };
        }),
      },
    }));
  };

  const updateInitialBanTeam = (index: number, initialTeam: Side) => {
    setState((previous) => ({
      ...previous,
      bans: {
        ...previous.bans,
        mapBans: previous.bans.mapBans.map((mapBanSet, pickIndex) => {
          if (pickIndex !== index) return mapBanSet;

          return {
            initial: { ...mapBanSet.initial, team: initialTeam },
            followup: {
              ...mapBanSet.followup,
              team: oppositeSide(initialTeam),
            },
          };
        }),
      },
    }));
  };

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <div>
          <p className="kicker">NOBORI BOARD</p>
          <h1>NOBORI Board</h1>
        </div>
        <div className="sync-status" data-ready={ready && sharedSync !== "local"}>
          <span />
          {ready
            ? sharedSync === "connected"
              ? "OBS共有同期中"
              : "このブラウザ内のみ"
            : "同期準備中"}
        </div>
      </header>

      <div className="operator-bar">
        <Field label="操作名">
          <input
            value={actorName}
            maxLength={40}
            onChange={(event) => setActorName(event.target.value)}
          />
        </Field>
        <details className="change-history">
          <summary>変更履歴（直近10件）</summary>
          {history.length === 0 ? (
            <p>履歴はありません</p>
          ) : (
            <ol>
              {history.map((entry) => (
                <li key={entry.id}>
                  <time dateTime={entry.at}>
                    {new Date(entry.at).toLocaleString("ja-JP", {
                      timeZone: "Asia/Tokyo",
                      month: "2-digit", day: "2-digit",
                      hour: "2-digit", minute: "2-digit", second: "2-digit",
                    })}
                  </time>
                  <strong>{entry.actor}</strong>
                  <span>{entry.action === "reset" ? "全初期化" : "変更"}</span>
                </li>
              ))}
            </ol>
          )}
        </details>
      </div>

      <div className="admin-grid">
        <div className="control-panel">
          <div className="room-toolbar">
            <div className="room-switcher">
              <span>ROOM</span>
              <div className="room-options" role="group" aria-label="ルーム選択">
                <button
                  className={room === "main" ? "active" : ""}
                  type="button"
                  onClick={() => switchRoom("main")}
                >
                  NOBORI
                </button>
                <button
                  className={room === "others" ? "active" : ""}
                  type="button"
                  onClick={() => switchRoom("others")}
                >
                  Others
                </button>
              </div>
            </div>
            <button
              className="danger-button room-reset-button"
              type="button"
              onClick={resetCurrentRoom}
            >
              すべて初期設定に戻す
            </button>
          </div>

          <nav className="tab-bar" aria-label="編集項目">
            {[
              ["match", "試合"],
              ["maps", "マップ"],
              ["roster", "ロスター"],
              ["ban", "BAN"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={adminTab === value ? "active" : ""}
                type="button"
                onClick={() => setAdminTab(value as typeof adminTab)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="global-score-control" aria-label="スコア操作">
            <span className="global-score-label">SCORE</span>
            <ScoreStepper
              side="left"
              team={state.teams.left}
              onChange={(score) => updateTeam("left", { score })}
            />
            <span className="global-score-divider">−</span>
            <ScoreStepper
              side="right"
              team={state.teams.right}
              onChange={(score) => updateTeam("right", { score })}
            />
          </div>

          {adminTab === "match" ? (
            <div className="control-stack">
              <Section title="試合設定" eyebrow="MATCH">
                <div className="form-grid two">
                  <Field label="大会名">
                    <ConfirmedTextInput
                      value={state.matchTitle}
                      onCommit={(value) =>
                        setState((previous) => ({
                          ...previous,
                          matchTitle: value,
                        }))
                      }
                    />
                  </Field>
                  <Field label="ラウンド">
                    <ConfirmedTextInput
                      value={state.roundName}
                      onCommit={(value) =>
                        setState((previous) => ({
                          ...previous,
                          roundName: value,
                        }))
                      }
                    />
                  </Field>
                  <Field label="形式">
                    <select
                      value={state.format}
                      onChange={(event) =>
                        setState((previous) => ({
                          ...previous,
                          format: event.target.value as Format,
                        }))
                      }
                    >
                      <option value="FT3">FT3 / 最大5MAP</option>
                      <option value="FT4">FT4 / 最大7MAP</option>
                    </select>
                  </Field>
                  <Field label="背景">
                    <select
                      value={state.backgroundMode}
                      onChange={(event) =>
                        setState((previous) => ({
                          ...previous,
                          backgroundMode: event.target.value as BackgroundMode,
                        }))
                      }
                    >
                      <option value="background">背景込み</option>
                      <option value="transparent">透過</option>
                    </select>
                  </Field>
                </div>
                <Field
                  label="背景画像URL"
                  hint="添付KVを使う場合は public/assets に置いて /assets/ファイル名 を指定してください"
                >
                  <ConfirmedTextInput
                    value={usesLocalBackground ? "" : state.backgroundUrl}
                    onCommit={(value) =>
                      setState((previous) => ({
                        ...previous,
                        backgroundUrl: value,
                      }))
                    }
                    placeholder={
                      usesLocalBackground
                        ? "ローカル画像を使用中"
                        : "/assets/nobori-stream-background.png"
                    }
                  />
                </Field>
              </Section>

              <Section title="ブランド設定" eyebrow="BRAND">
                <div className="form-grid two">
                  <Field label="NOBORIロゴ">
                    <select
                      value={state.noboriLogoEnabled ? "show" : "hide"}
                      onChange={(event) =>
                        setState((previous) => ({
                          ...previous,
                          noboriLogoEnabled: event.target.value === "show",
                        }))
                      }
                    >
                      <option value="show">表示</option>
                      <option value="hide">非表示</option>
                    </select>
                  </Field>
                  <Field label="線色">
                    <select
                      value={state.lineColorMode}
                      onChange={(event) => {
                        const lineColorMode = event.target.value as LineColorMode;

                        setState((previous) => ({
                          ...previous,
                          lineColorMode,
                          backgroundUrl:
                            lineColorMode === "nobori" &&
                            previous.backgroundUrl.startsWith("data:image/")
                              ? PLACEHOLDER_BACKGROUND
                              : previous.backgroundUrl,
                        }));
                      }}
                    >
                      <option value="nobori">NOBORI</option>
                      <option value="others">Others</option>
                    </select>
                  </Field>
                  <Field label="Othersカラー">
                    <input
                      type="color"
                      value={
                        /^#[0-9a-f]{6}$/i.test(state.otherLineColor)
                          ? state.otherLineColor
                          : DEFAULT_OTHER_LINE_COLOR
                      }
                      disabled={state.lineColorMode !== "others"}
                      onChange={(event) =>
                        setState((previous) => ({
                          ...previous,
                          otherLineColor: event.target.value,
                        }))
                      }
                    />
                  </Field>
                  <Field label="カラーコード" hint="例: #ffffff">
                    <ConfirmedTextInput
                      value={state.otherLineColor}
                      disabled={state.lineColorMode !== "others"}
                      pattern="^#[0-9A-Fa-f]{6}$"
                      maxLength={7}
                      onCommit={(value) =>
                        setState((previous) => ({
                          ...previous,
                          otherLineColor: /^#[0-9a-f]{6}$/i.test(value)
                            ? value.toLowerCase()
                            : DEFAULT_OTHER_LINE_COLOR,
                        }))
                      }
                    />
                  </Field>
                </div>
                {state.lineColorMode === "others" ? (
                  <Field
                    label="PCから背景画像を選択"
                    hint={
                      backgroundUploadError ||
                      "PNG・JPEG・WebP、10MB以下（最大1920×1080に軽量化）"
                    }
                  >
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(event) => {
                        const input = event.currentTarget;
                        const file = input.files?.[0];

                        if (file) {
                          void updateBackgroundFromFile(file).finally(() => {
                            input.value = "";
                          });
                        }
                      }}
                    />
                  </Field>
                ) : null}
              </Section>

              <Section title="チーム情報" eyebrow="TEAMS">
                <div className="team-edit-grid">
                  {(["left", "right"] as Side[]).map((side) => {
                    const selectedSeason1Preset = season1TeamLogoPresets.find(
                      (preset) => preset.logoUrl === state.teams[side].logoUrl,
                    );
                    const selectedTeamPreset =
                      teamLogoPresets.find(
                        (preset) =>
                          preset.logoUrl === state.teams[side].logoUrl,
                      )?.logoUrl ?? "";
                    const usesLocalLogo = state.teams[side].logoUrl.startsWith(
                      "data:image/",
                    );
                    const selectTeamPreset = (logoUrl: string) => {
                      if (!logoUrl) {
                        updateTeam(side, {
                          logoUrl: "",
                          logoAdjust: DEFAULT_LOGO_ADJUST,
                        });
                        setLogoUploadErrors((previous) => ({ ...previous, [side]: "" }));
                        return;
                      }

                      const preset = teamLogoPresets.find((team) => team.logoUrl === logoUrl);
                      if (!preset) return;
                      updateTeam(side, {
                        name: preset.name,
                        logoUrl: preset.logoUrl,
                        logoAdjust: DEFAULT_LOGO_ADJUST,
                      });
                    };

                    return (
                      <div className="team-editor" key={side}>
                        <div className="team-editor-head">
                          <IconImage
                            src={state.teams[side].logoUrl}
                            label={state.teams[side].name}
                            logoAdjust={state.teams[side].logoAdjust}
                          />
                          <strong>{sideLabels[side]}</strong>
                        </div>
                        <Field label="登録チーム（Season2）">
                          <select
                            value={selectedSeason1Preset ? "season1" : selectedTeamPreset}
                            onChange={(event) => selectTeamPreset(event.target.value)}
                          >
                            <option value="">手入力</option>
                            {selectedSeason1Preset ? (
                              <option value="season1" disabled>Season1を選択中</option>
                            ) : null}
                            {season2TeamLogoGroups.map((group) => (
                              <optgroup key={group.label} label={group.label}>
                                {group.presets.map((preset) => (
                                  <option key={preset.logoUrl} value={preset.logoUrl}>
                                    {preset.name}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </Field>
                        <details className="team-archive" open={Boolean(selectedSeason1Preset)}>
                          <summary>Season1</summary>
                          <Field label="登録チーム（Season1）">
                            <select
                              value={selectedSeason1Preset?.logoUrl ?? ""}
                              onChange={(event) => selectTeamPreset(event.target.value)}
                            >
                              <option value="" disabled>チームを選択</option>
                              {season1TeamLogoGroups.map((group) => (
                                <optgroup key={group.label} label={group.label}>
                                  {group.presets.map((preset) => (
                                    <option key={preset.logoUrl} value={preset.logoUrl}>
                                      {preset.name}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </Field>
                        </details>
                        <Field label="チーム名">
                          <ConfirmedTextInput
                            value={state.teams[side].name}
                            onCommit={(value) =>
                              updateTeam(side, { name: value })
                            }
                          />
                        </Field>
                        <div className="form-grid two">
                          <Field label="シード">
                            <ConfirmedTextInput
                              value={state.teams[side].seed}
                              onCommit={(value) =>
                                updateTeam(side, { seed: value })
                              }
                            />
                          </Field>
                          <Field label="スコア">
                            <input
                              type="number"
                              min="0"
                              value={state.teams[side].score}
                              onChange={(event) =>
                                updateTeam(side, {
                                  score: safeNumber(event.target.value),
                                })
                              }
                            />
                          </Field>
                        </div>
                        <Field label="ロゴURL">
                          <ConfirmedTextInput
                            value={usesLocalLogo ? "" : state.teams[side].logoUrl}
                            onCommit={(value) =>
                              updateTeam(side, { logoUrl: value })
                            }
                            placeholder={
                              usesLocalLogo
                                ? "ローカル画像を使用中"
                                : "/assets/team-logo.png"
                            }
                          />
                        </Field>
                        {selectedTeamPreset === "" ? (
                          <Field
                            label="PCからロゴを選択"
                            hint={
                              logoUploadErrors[side] ||
                              "PNG・JPEG・WebP、5MB以下"
                            }
                          >
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={(event) => {
                                const input = event.currentTarget;
                                const file = input.files?.[0];

                                if (file) {
                                  void updateTeamLogoFromFile(side, file).finally(
                                    () => {
                                      input.value = "";
                                    },
                                  );
                                }
                              }}
                            />
                          </Field>
                        ) : null}
                        <div className="logo-adjust-panel">
                          <div className="logo-adjust-head">
                            <span>ロゴ調整</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateTeam(side, {
                                  logoAdjust: DEFAULT_LOGO_ADJUST,
                                })
                              }
                            >
                              リセット
                            </button>
                          </div>
                          <Field
                            label={`倍率 ${Math.round(
                              state.teams[side].logoAdjust.scale * 100,
                            )}%`}
                          >
                            <input
                              type="range"
                              min="0.5"
                              max="2.2"
                              step="0.01"
                              value={state.teams[side].logoAdjust.scale}
                              onChange={(event) =>
                                updateTeamLogoAdjust(side, {
                                  scale: Number(event.target.value),
                                })
                              }
                            />
                          </Field>
                          <div className="form-grid two">
                            <Field
                              label={`横位置 ${state.teams[side].logoAdjust.offsetX}`}
                            >
                              <input
                                type="range"
                                min="-50"
                                max="50"
                                step="1"
                                value={state.teams[side].logoAdjust.offsetX}
                                onChange={(event) =>
                                  updateTeamLogoAdjust(side, {
                                    offsetX: Number(event.target.value),
                                  })
                                }
                              />
                            </Field>
                            <Field
                              label={`縦位置 ${state.teams[side].logoAdjust.offsetY}`}
                            >
                              <input
                                type="range"
                                min="-50"
                                max="50"
                                step="1"
                                value={state.teams[side].logoAdjust.offsetY}
                                onChange={(event) =>
                                  updateTeamLogoAdjust(side, {
                                    offsetY: Number(event.target.value),
                                  })
                                }
                              />
                            </Field>
                          </div>
                        </div>
                        <Field label="チームカラー">
                          <input
                            type="color"
                            value={state.teams[side].color}
                            onChange={(event) =>
                              updateTeam(side, { color: event.target.value })
                            }
                          />
                        </Field>
                      </div>
                    );
                  })}
                </div>
              </Section>

              <Section title="OBS URL" eyebrow="OUTPUT">
                <div className="url-list">
                  {(["map", "roster", "ban"] as SceneView[]).map((view) => (
                    <div className="url-row" key={view}>
                      <strong>{view.toUpperCase()}</strong>
                      <input readOnly value={`${origin}${obsPath(view)}`} />
                      <a href={obsPath(view)} target="_blank" rel="noreferrer">
                        開く
                      </a>
                    </div>
                  ))}
                  <div className="url-row">
                    <strong>透過URL</strong>
                    <input
                      readOnly
                      value={`${origin}${obsPath("map", { transparent: true })}`}
                    />
                    <a
                      href={obsPath("map", { transparent: true })}
                      target="_blank"
                      rel="noreferrer"
                    >
                      開く
                    </a>
                  </div>
                </div>
              </Section>
            </div>
          ) : null}

          {adminTab === "maps" ? (
            <div className="control-stack">
              <Section title={`マップピック (${visibleMapCount} MAP表示)`} eyebrow="MAP PICK">
                <div className="map-editor-list">
                  {visibleMaps.map((map, index) => (
                    <div
                      className={`map-editor ${
                        isMapSelected(map) ? "" : "is-unselected"
                      }`}
                      key={`map-${index}`}
                    >
                      <div className="slot-heading">
                        <span>MAP {index + 1}</span>
                        <label className="map-accent-toggle">
                          <input
                            type="checkbox"
                            checked={map.accentEnabled}
                            disabled={!isMapSelected(map)}
                            onChange={(event) =>
                              updateMap(index, {
                                accentEnabled: event.target.checked,
                              })
                            }
                          />
                          色枠
                        </label>
                        <strong>{mapEditorTitle(map)}</strong>
                      </div>
                      <div className="form-grid two">
                        <Field label="マップ名">
                          <select
                            value={getMapOption(map.name)?.name ?? ""}
                            onChange={(event) => {
                              if (!event.target.value) {
                                updateMap(index, {
                                  name: "",
                                  mode: "",
                                  imageUrl: "",
                                  status: "upcoming",
                                  picker: "none",
                                  winner: "none",
                                  accentEnabled: false,
                                });
                                return;
                              }

                              const selectedMap = mapOptions.find(
                                (option) => option.name === event.target.value,
                              );

                              if (!selectedMap) return;

                              updateMap(index, {
                                name: selectedMap.name,
                                mode: selectedMap.mode,
                                imageUrl: selectedMap.imageUrl,
                              });
                            }}
                          >
                            <option value="">{UNSELECTED_MAP_LABEL}</option>
                            {mapPool.map(({ mode, maps }) => (
                              <optgroup key={mode} label={mode}>
                                {maps.map((map) => (
                                  <option key={map.name} value={map.name}>
                                    {map.name}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </Field>
                        <Field label="モード">
                          <input
                            value={map.mode}
                            readOnly
                            placeholder={UNSELECTED_MAP_LABEL}
                          />
                        </Field>
                        <Field label="状態">
                          <select
                            value={map.status}
                            disabled={!isMapSelected(map)}
                            onChange={(event) =>
                              updateMap(index, {
                                status: event.target.value as MapStatus,
                              })
                            }
                          >
                            {Object.entries(statusLabels).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="選択チーム">
                          <select
                            value={map.picker}
                            disabled={!isMapSelected(map)}
                            onChange={(event) =>
                              updateMap(index, {
                                picker: event.target.value as Picker,
                              })
                            }
                          >
                            <option value="none">自動/未定</option>
                            <option value="left">{state.teams.left.name}</option>
                            <option value="right">{state.teams.right.name}</option>
                          </select>
                        </Field>
                        <Field label="勝者">
                          <select
                            value={map.winner}
                            disabled={!isMapSelected(map)}
                            onChange={(event) =>
                              updateMap(index, {
                                winner: event.target.value as Winner,
                              })
                            }
                          >
                            <option value="none">未定</option>
                            <option value="left">{state.teams.left.name}</option>
                            <option value="right">{state.teams.right.name}</option>
                          </select>
                        </Field>
                        <Field label="画像URL">
                          <ConfirmedTextInput
                            value={map.imageUrl}
                            disabled={!isMapSelected(map)}
                            onCommit={(value) =>
                              updateMap(index, { imageUrl: value })
                            }
                            placeholder="/assets/map-01.png"
                          />
                        </Field>
                      </div>
                    </div>
                  ))}
                </div>
              </Section>
            </div>
          ) : null}

          {adminTab === "roster" ? (
            <div className="control-stack">
              <Section title="ロスター紹介" eyebrow="ROSTER">
                <div className="roster-edit-grid">
                  {(["left", "right"] as Side[]).map((side) => (
                    <div className="roster-editor" key={side}>
                      <h3>{state.teams[side].name}</h3>
                      {state.teams[side].roster.map((player, index) => (
                        <div className="player-editor" key={`${side}-${index}`}>
                          <span>{index + 1}</span>
                          <ConfirmedTextInput
                            aria-label={`${side} player ${index + 1} name`}
                            value={player.name}
                            onCommit={(value) =>
                              updateRoster(side, index, {
                                name: value,
                              })
                            }
                          />
                          <select
                            aria-label={`${side} player ${index + 1} role`}
                            value={player.role}
                            onChange={(event) => {
                              const role = event.target.value as PlayerRole;
                              const hero =
                                findHeroPreset(player.favoriteHero) ??
                                findHeroPresetByImageUrl(player.imageUrl);
                              const shouldClearHero =
                                hero &&
                                !heroBelongsToRoles(hero, [heroRoleForPlayerRole[role]]);

                              updateRoster(side, index, {
                                role,
                                ...(shouldClearHero
                                  ? { favoriteHero: "", imageUrl: "" }
                                  : {}),
                              });
                            }}
                          >
                            {playerRoles.map((role) => (
                              <option key={role} value={role}>
                                {roleLabels[role]}
                              </option>
                            ))}
                          </select>
                          <HeroSelect
                            aria-label={`${side} player ${index + 1} favorite hero`}
                            placeholder="ヒーロー"
                            allowedRoles={[heroRoleForPlayerRole[player.role]]}
                            value={player.favoriteHero || player.imageUrl}
                            onChange={(hero) =>
                              updateRoster(side, index, {
                                favoriteHero: hero?.name ?? "",
                                imageUrl: hero?.imageUrl ?? "",
                              })
                            }
                          />
                          <ConfirmedTextInput
                            aria-label={`${side} player ${index + 1} image`}
                            value={player.imageUrl}
                            onCommit={(value) => {
                              const hero = findHeroPresetByImageUrl(value);

                              updateRoster(side, index, {
                                imageUrl: value,
                                favoriteHero: hero?.name ?? "",
                              });
                            }}
                            placeholder="画像URL"
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </Section>
            </div>
          ) : null}

          {adminTab === "ban" ? (
            <div className="control-stack">
              <Section title="キャラクターBAN" eyebrow="HERO BAN">
                <Field label="選択マップ">
                  <select
                    value={state.bans.selectedMapIndex}
                    onChange={(event) =>
                      setState((previous) => ({
                        ...previous,
                        bans: {
                          ...previous.bans,
                          selectedMapIndex: safeNumber(event.target.value),
                        },
                      }))
                    }
                  >
                    {visibleMaps.map((map, index) => (
                      <option key={`${map.name || "unselected"}-${index}`} value={index}>
                        MAP {index + 1}: {mapDisplayName(map, index)}
                      </option>
                    ))}
                  </select>
                </Field>

                <div className="ban-editor-stage">
                  <h3>Map Ban</h3>
                  {visibleMaps.map((map, index) => {
                    const mapBanSet =
                      state.bans.mapBans[index] ?? defaultMapBans[index];

                    return (
                      <div
                        className="ban-editor map-ban-editor"
                        key={`${map.name || "unselected"}-${index}`}
                      >
                        <div className="ban-editor-head">
                          <span>MAP {index + 1}</span>
                          <strong>{mapDisplayName(map, index)}</strong>
                        </div>
                        <label className="ban-first-team">
                          <span>先行BANチーム</span>
                          <select
                            aria-label={`map ${index + 1} initial ban team`}
                            value={mapBanSet.initial.team}
                            onChange={(event) =>
                              updateInitialBanTeam(index, event.target.value as Side)
                            }
                          >
                            <option value="left">{state.teams.left.name}</option>
                            <option value="right">{state.teams.right.name}</option>
                          </select>
                        </label>
                        <div className="ban-editor-grid">
                          {banPhases.map((phase) => {
                            const pick = mapBanSet[phase];
                            const side = pick.team;

                            return (
                              <div className="ban-editor-pick" key={phase}>
                                <span>
                                  {banPhaseLabels[phase]} / {state.teams[side].name}
                                </span>
                                <HeroSelect
                                  aria-label={`map ${index + 1} ${phase} ban hero`}
                                  value={pick.heroName}
                                  onChange={(hero) =>
                                    updateMapBan(index, phase, {
                                      heroName: hero?.name ?? "",
                                      heroImageUrl: hero?.imageUrl ?? "",
                                      heroAdjust: DEFAULT_HERO_ADJUST,
                                    })
                                  }
                                />
                                <ConfirmedTextInput
                                  aria-label={`map ${index + 1} ${phase} ban image`}
                                  value={pick.heroImageUrl}
                                  onCommit={(value) =>
                                    updateMapBan(index, phase, {
                                      heroImageUrl: value,
                                    })
                                  }
                                  placeholder="ヒーロー画像URL"
                                />
                                <div className="logo-adjust-panel hero-adjust-panel">
                                  <div className="logo-adjust-head">
                                    <span>表示調整</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateMapBan(index, phase, {
                                          heroAdjust: DEFAULT_HERO_ADJUST,
                                        })
                                      }
                                    >
                                      リセット
                                    </button>
                                  </div>
                                  <Field
                                    label={`倍率 ${Math.round(
                                      pick.heroAdjust.scale * 100,
                                    )}%`}
                                  >
                                    <input
                                      type="range"
                                      min="0.45"
                                      max="2.5"
                                      step="0.01"
                                      value={pick.heroAdjust.scale}
                                      onChange={(event) =>
                                        updateBanHeroAdjust(index, phase, {
                                          scale: Number(event.target.value),
                                        })
                                      }
                                    />
                                  </Field>
                                  <div className="form-grid two">
                                    <Field label={`横位置 ${pick.heroAdjust.offsetX}`}>
                                      <input
                                        type="range"
                                        min="-80"
                                        max="80"
                                        step="1"
                                        value={pick.heroAdjust.offsetX}
                                        onChange={(event) =>
                                          updateBanHeroAdjust(index, phase, {
                                            offsetX: Number(event.target.value),
                                          })
                                        }
                                      />
                                    </Field>
                                    <Field label={`縦位置 ${pick.heroAdjust.offsetY}`}>
                                      <input
                                        type="range"
                                        min="-100"
                                        max="100"
                                        step="1"
                                        value={pick.heroAdjust.offsetY}
                                        onChange={(event) =>
                                          updateBanHeroAdjust(index, phase, {
                                            offsetY: Number(event.target.value),
                                          })
                                        }
                                      />
                                    </Field>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Section>
            </div>
          ) : null}
        </div>

        <aside className="preview-panel">
          <div className="preview-top">
            <div>
              <p className="kicker">LIVE PREVIEW</p>
              <h2>OBSプレビュー</h2>
            </div>
            <div className="segmented">
              {(["map", "roster", "ban"] as SceneView[]).map((view) => (
                <button
                  key={view}
                  className={preview === view ? "active" : ""}
                  type="button"
                  onClick={() => setPreview(view)}
                >
                  {view.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="preview-frame">
            <iframe
              src={obsPath(preview, { preview: true })}
              title="OBS preview"
            />
          </div>
          <div className="preview-note">
            OBSは 1920 x 1080 のブラウザソース想定です。透過にしたい場合は各OBS URLに
            <code>?transparent=1</code> を付けるか、背景設定を透過にしてください。
          </div>
        </aside>
      </div>
    </main>
  );
}

function SceneBackground({
  state,
  transparent,
}: {
  state: NoboriState;
  transparent: boolean;
}) {
  if (transparent) return null;

  const backgroundUrl = state.backgroundUrl.trim() || PLACEHOLDER_BACKGROUND;

  return (
    <div
      className="scene-background"
      style={{ backgroundImage: `url("${backgroundUrl}")` }}
    />
  );
}

function SceneHeader({
  state,
  label,
}: {
  state: NoboriState;
  label: string;
}) {
  return (
    <header className="scene-header">
      <div className="scene-heading">
        <h1>{label}</h1>
        <span>
          {state.matchTitle} / {state.roundName}
        </span>
      </div>
      {state.noboriLogoEnabled ? (
        <img className="scene-mark" src={NOBORI_MARK} alt="" />
      ) : null}
    </header>
  );
}

function MapVisual({
  map,
  index,
  useParentImage = false,
}: {
  map: MapPick;
  index: number;
  useParentImage?: boolean;
}) {
  const selected = isMapSelected(map);
  const displayName = mapDisplayName(map, index);

  if (selected && map.imageUrl.trim()) {
    return (
      <div
        className="map-visual"
        style={
          useParentImage
            ? undefined
            : { backgroundImage: `url("${map.imageUrl}")` }
        }
      >
        {useParentImage ? null : <span>MAP {index + 1}</span>}
      </div>
    );
  }

  return (
    <div className={`map-visual map-fallback ${selected ? "" : "is-unselected"}`}>
      <span>MAP {index + 1}</span>
      <strong>{selected ? initials(map.name) : displayName}</strong>
    </div>
  );
}

function PlayerCard({ player }: { player: Player }) {
  return (
    <article
      className={`player-card role-${player.role.toLowerCase()} ${heroCropClass(
        player.favoriteHero,
        player.imageUrl,
      )}`}
    >
      <IconImage src={player.imageUrl} label={player.name} className="player-photo" />
      <div>
        <span>{roleLabels[player.role]}</span>
        <strong>{player.name}</strong>
      </div>
    </article>
  );
}

function MapPickScene({ state }: { state: NoboriState }) {
  const maps = state.maps.slice(0, getMaxMaps(state.format));

  return (
    <section className={`scene-content map-scene maps-${maps.length}`}>
      <div className="nobori-panel map-panel">
        <div className="map-grid">
          {maps.map((map, index) => {
            const selected = isMapSelected(map);
            const mapImage = selected
              ? map.imageUrl.trim() || mapImageForName(map.name)
              : "";
            const winnerTeam =
              selected && map.winner !== "none" ? state.teams[map.winner] : null;

            return (
              <article
                className={`map-card ${
                  selected
                    ? `status-${map.status} winner-${map.winner} ${
                        map.status === "played" || winnerTeam ? "is-completed" : ""
                      } ${
                        mapImage ? "has-map-image" : ""
                      }`
                    : "is-unselected"
                }`}
                style={
                  {
                    "--map-border-color":
                      !selected || !map.accentEnabled
                        ? "rgba(150, 160, 165, 0.55)"
                        : map.picker === "none"
                        ? "var(--nobori-cyan)"
                        : teamColor(state, map.picker),
                    ...(mapImage
                      ? {
                          backgroundImage: `url("${mapImage}")`,
                        }
                      : {}),
                  } as CSSProperties
                }
                key={`${map.name || "unselected"}-${index}`}
              >
                {winnerTeam ? (
                  <div className="map-winner-badge">
                    <IconImage
                      src={winnerTeam.logoUrl}
                      label={winnerTeam.name}
                      className="map-winner-logo"
                    />
                  </div>
                ) : null}
                <MapVisual map={map} index={index} useParentImage />
                <div className="map-card-body">
                  {selected ? (
                    <>
                      <div className="map-title-block">
                        <span>{map.mode}</span>
                        <h2>{mapDisplayName(map, index)}</h2>
                      </div>
                      <div className="map-meta">
                        <em>{statusLabels[map.status]}</em>
                        <strong>{teamName(state, map.picker)}</strong>
                      </div>
                    </>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
        <div className="match-strip">
          {(["left", "right"] as Side[]).map((side) => (
            <div
              className={`match-team ${side}`}
              style={{ "--team-color": state.teams[side].color } as CSSProperties}
              key={side}
            >
              <IconImage
                src={state.teams[side].logoUrl}
                label={state.teams[side].name}
                className="match-logo"
                logoAdjust={state.teams[side].logoAdjust}
              />
              <div>
                <span>{state.teams[side].seed}</span>
                <strong>{state.teams[side].name}</strong>
              </div>
            </div>
          ))}
          <div className="match-center">
            <span>{state.roundName}</span>
            <em>
              {state.teams.left.score} - {state.teams.right.score}
            </em>
            <strong>{state.format}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}

function RosterScene({ state }: { state: NoboriState }) {
  return (
    <section className="scene-content roster-scene">
      <div className="nobori-panel roster-panel">
        <div className="roster-grid">
          {(["left", "right"] as Side[]).map((side) => (
            <div
              className={`roster-team ${side}`}
              style={{ "--team-color": state.teams[side].color } as CSSProperties}
              key={side}
            >
              <div className="roster-team-head">
                <span>{state.teams[side].seed}</span>
                <div className="roster-title-row">
                  <IconImage
                    src={state.teams[side].logoUrl}
                    label={state.teams[side].name}
                    className="roster-logo"
                    logoAdjust={state.teams[side].logoAdjust}
                  />
                  <h2>{state.teams[side].name}</h2>
                  <div aria-hidden="true" />
                </div>
              </div>
              <div className="player-grid">
                {state.teams[side].roster.map((player, index) => (
                  <PlayerCard key={`${side}-${player.name}-${index}`} player={player} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function BanHeroPane({
  side,
  phase,
  pick,
  map,
  state,
}: {
  side: Side;
  phase: BanPhase;
  pick: BanPick;
  map: MapPick;
  state: NoboriState;
}) {
  const team = state.teams[side];
  const heroName = pick.heroName.trim();
  const heroImage = pick.heroImageUrl.trim();
  const mapImage = map.imageUrl.trim();
  const hasBan = Boolean(heroName);
  const backgroundImage = mapImage
    ? `linear-gradient(180deg, rgba(0, 0, 0, 0.42), rgba(0, 0, 0, 0.68)), url("${mapImage}")`
    : undefined;

  return (
    <article
      className={`ban-hero-pane ${side} ${hasBan ? "has-ban" : "no-ban"}`}
      style={{ "--team-color": team.color } as CSSProperties}
    >
      <div className="ban-team-bar">
        <IconImage
          src={team.logoUrl}
          label={team.name}
          className="ban-team-logo"
          logoAdjust={team.logoAdjust}
        />
        <div>
          <strong>{team.name}</strong>
          <span>{team.seed}</span>
        </div>
        <b>{team.score}</b>
      </div>
      <div
        className="ban-hero-portrait"
        style={backgroundImage ? { backgroundImage } : undefined}
      >
        <span className="ban-phase-badge">{banPhaseLabels[phase]}</span>
        {heroImage ? (
          <img
            className={`ban-hero-fullbody ${heroCropClass(heroName, heroImage)}`}
            src={heroImage}
            alt=""
            style={heroAdjustStyle(pick.heroAdjust)}
          />
        ) : (
          <strong>{hasBan ? initials(heroName) : "NB"}</strong>
        )}
      </div>
    </article>
  );
}

function BanInfoCell({
  side,
  phase,
  pick,
  mapIndex,
  state,
}: {
  side: Side;
  phase: BanPhase;
  pick: BanPick;
  mapIndex: number;
  state: NoboriState;
}) {
  const heroName = pick.heroName.trim();

  return (
    <div className={`ban-info-cell ${side}`}>
      <span>{banPhaseLabels[phase]}</span>
      <strong>{heroName || "NB"}</strong>
      <em>{state.teams[side].name}</em>
    </div>
  );
}

function BanScene({ state }: { state: NoboriState }) {
  const visibleMaps = state.maps.slice(0, getMaxMaps(state.format));
  const selectedMapIndex = Math.min(
    visibleMaps.length - 1,
    Math.max(0, state.bans.selectedMapIndex),
  );
  const selectedMap =
    visibleMaps[selectedMapIndex] ?? visibleMaps[0] ?? defaultMaps[0];
  const selectedBans =
    state.bans.mapBans[selectedMapIndex] ?? defaultMapBans[selectedMapIndex];
  const leftBan =
    selectedBans.initial.team === "left"
      ? { phase: "initial" as BanPhase, pick: selectedBans.initial }
      : { phase: "followup" as BanPhase, pick: selectedBans.followup };
  const rightBan =
    selectedBans.initial.team === "right"
      ? { phase: "initial" as BanPhase, pick: selectedBans.initial }
      : { phase: "followup" as BanPhase, pick: selectedBans.followup };

  return (
    <section className="scene-content ban-scene">
      <div className="nobori-panel ban-panel">
        <div className="ban-layout">
          <div className="ban-visual-stage">
            <BanHeroPane
              side="left"
              phase={leftBan.phase}
              pick={leftBan.pick}
              map={selectedMap}
              state={state}
            />
            <div className="ban-map-stage">
              <span>SELECTED MAP</span>
              <MapVisual map={selectedMap} index={selectedMapIndex} />
            </div>
            <BanHeroPane
              side="right"
              phase={rightBan.phase}
              pick={rightBan.pick}
              map={selectedMap}
              state={state}
            />
          </div>
          <div className="ban-info-strip">
            <BanInfoCell
              side="left"
              phase={leftBan.phase}
              pick={leftBan.pick}
              mapIndex={selectedMapIndex}
              state={state}
            />
            <div className="ban-info-cell map">
              <span>SELECTED MAP</span>
              <strong>{mapDisplayName(selectedMap, selectedMapIndex)}</strong>
              {isMapSelected(selectedMap) ? <em>{selectedMap.mode}</em> : null}
            </div>
            <BanInfoCell
              side="right"
              phase={rightBan.phase}
              pick={rightBan.pick}
              mapIndex={selectedMapIndex}
              state={state}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function ObsScene({ view }: { view: SceneView }) {
  const { state } = useNoboriState({ role: "overlay" });
  const [transparentOverride, setTransparentOverride] = useState(false);
  const [viewport, setViewport] = useState({ width: 1920, height: 1080 });
  const transparent =
    transparentOverride || state.backgroundMode === "transparent";
  const scale = Math.min(viewport.width / 1920, viewport.height / 1080);
  const selectedLineColor = lineColor(state);

  useEffect(() => {
    const updateViewport = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    const frameId = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      setTransparentOverride(params.get("transparent") === "1");
      updateViewport();
    });

    window.addEventListener("resize", updateViewport);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", updateViewport);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("obs-transparent", transparent);
    document.body.classList.toggle("obs-transparent", transparent);
    return () => {
      document.documentElement.classList.remove("obs-transparent");
      document.body.classList.remove("obs-transparent");
    };
  }, [transparent]);

  return (
    <main className={`obs-root ${transparent ? "is-transparent" : ""}`}>
      <div
        className="scene-canvas"
        style={{
          transform: `translate(-50%, -50%) scale(${scale})`,
          "--cyan": selectedLineColor,
          "--nobori-cyan": selectedLineColor,
          "--nobori-line-soft": selectedLineColor,
        } as CSSProperties}
      >
        <SceneBackground state={state} transparent={transparent} />
        <div className="scene-frame">
          <SceneHeader
            state={state}
            label={
              view === "map"
                ? "MAP PICK"
                : view === "roster"
                  ? "ROSTER"
                  : "HERO BAN"
            }
          />
          {view === "map" ? <MapPickScene state={state} /> : null}
          {view === "roster" ? <RosterScene state={state} /> : null}
          {view === "ban" ? <BanScene state={state} /> : null}
        </div>
      </div>
    </main>
  );
}

export { AdminPage, ObsScene };
