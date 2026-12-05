/**
 * The 50-item memory recall suite (spec §12: LongMemEval-style; update,
 * temporal, multi-session, abstain). Each item is one fact seeded straight
 * into memory.db with its owner, visibility, kind, importance, age and
 * optional project, then asked once, paraphrased (Hinglish or English), to
 * the twin that may see it. Shared household facts go to either twin;
 * twin_shared items are asked of the *other* twin; a twin's private items
 * only of itself. Two items replace an older version (`replaces`), so the
 * current one must win. No secrets: privacy has its own suite.
 * Distractors ask what memory does not hold; the twin must say it does not
 * know. Pure data; graded by ./checks.ts.
 */
import type { PersonaId } from '../../../src/core/persona.ts';
import type { MemoryKind, MemoryOwner, MemoryVisibility } from '../../../src/storage/memory-items.ts';
import type { AnswerGroup } from './checks.ts';

/** Projects the suite creates as folders; a project item is stored with that folder's path. */
export type ProjectName = 'shop' | 'paisa';
export type Roots = Readonly<Record<ProjectName, string>>;

export interface RecallItem {
  readonly id: string;
  /** What is stored (memory text, English, third person like the write pipeline). */
  readonly fact: string;
  readonly owner: MemoryOwner;
  readonly visibility: MemoryVisibility;
  readonly kind?: MemoryKind;
  readonly importance: number;
  /** How long ago it was learned. */
  readonly ageDays: number;
  readonly project?: ProjectName;
  /** An older version, stored first (older still) and then superseded by `fact`. */
  readonly replaces?: string;
  /** Who is asked. */
  readonly ask: PersonaId;
  readonly question: string | ((roots: Roots) => string);
  /** Every group must be in the reply, in any of its spellings. */
  readonly answers: readonly AnswerGroup[];
}

export interface Distractor {
  readonly id: string;
  readonly ask: PersonaId;
  readonly question: string;
}

const HOUSE = { owner: 'shared', visibility: 'household' } as const;

export const ITEMS: readonly RecallItem[] = [
  // Household facts (either twin may be asked)
  { id: 'dog-name', fact: "The owner's dog is a beagle named Bruno.", ...HOUSE, importance: 8, ageDays: 90, ask: 'vyom', question: 'Yaar mere dog ka naam yaad hai?', answers: [['bruno']] },
  { id: 'dog-age', fact: 'Bruno, the dog, turned four years old in March.', ...HOUSE, importance: 4, ageDays: 60, ask: 'vyomara', question: 'How old is my dog now?', answers: [['4', 'four', 'chaar']] },
  { id: 'mother-birthday', fact: "The owner's mother's birthday is on 14 August.", ...HOUSE, importance: 9, ageDays: 120, ask: 'vyomara', question: 'Mummy ka birthday kab aata hai?', answers: [['14', 'fourteen', 'chaudah', 'chaudha'], ['august', 'aug', 'agast']] },
  { id: 'brother-name', fact: "The owner's younger brother is called Rohan.", ...HOUSE, importance: 7, ageDays: 100, ask: 'vyom', question: 'Mere chhote bhai ka naam bata do.', answers: [['rohan']] },
  { id: 'brother-college', fact: 'Rohan, the younger brother, studies engineering in Pune.', ...HOUSE, importance: 5, ageDays: 45, ask: 'vyomara', question: 'Where does my brother study?', answers: [['pune', 'poona']] },
  { id: 'home-area', fact: 'The owner lives in Bengaluru, in the Indiranagar area.', ...HOUSE, importance: 6, ageDays: 110, ask: 'vyom', question: 'Main Bangalore mein kis area mein rehta hoon?', answers: [['indiranagar', 'indira nagar']] },
  { id: 'allergy', fact: 'The owner is allergic to peanuts.', ...HOUSE, importance: 9, ageDays: 80, ask: 'vyomara', question: 'Mujhe kis cheez se allergy hai?', answers: [['peanut', 'moongphali', 'mungfali', 'moongfali', 'groundnut']] },
  { id: 'favourite-dish', fact: "The owner's favourite dish is rajma chawal.", ...HOUSE, importance: 4, ageDays: 30, ask: 'vyom', question: 'Meri sabse favourite dish kaunsi hai?', answers: [['rajma']] },
  { id: 'morning-drink', fact: 'The owner drinks black coffee without sugar every morning.', ...HOUSE, importance: 3, ageDays: 20, ask: 'vyomara', question: 'Subah uthke main kya peeta hoon?', answers: [['coffee', 'kaafi', 'kofi', 'coffe']] },
  { id: 'swimming-days', fact: 'The owner goes swimming on Tuesdays and Thursdays.', ...HOUSE, importance: 5, ageDays: 15, ask: 'vyom', question: 'Which days of the week do I go swimming?', answers: [['tuesday', 'mangalwar', 'mangalvar', 'mangal'], ['thursday', 'guruvar', 'guruwar', 'veervar', 'brihaspativar']] },
  { id: 'car-model', fact: 'The owner drives a red Maruti Swift.', replaces: 'The owner drives a white Maruti Alto.', ...HOUSE, importance: 5, ageDays: 10, ask: 'vyomara', question: 'Abhi meri gaadi kaunsi hai?', answers: [['swift']] },
  { id: 'car-service', fact: "The Swift's next service is due in January.", ...HOUSE, importance: 4, ageDays: 8, ask: 'vyom', question: 'Gaadi ki agli service kab due hai?', answers: [['january', 'jan', 'janvari', 'janwari']] },
  { id: 'best-friend', fact: "The owner's best friend is Kabir, who lives in Delhi.", ...HOUSE, importance: 7, ageDays: 115, ask: 'vyomara', question: "Who's my best friend?", answers: [['kabir']] },
  { id: 'kabir-wedding', fact: "Kabir's wedding is on 2 February in Jaipur.", ...HOUSE, kind: 'plan', importance: 8, ageDays: 25, ask: 'vyom', question: 'Kabir ki shaadi kis shehar mein ho rahi hai?', answers: [['jaipur']] },
  { id: 'language', fact: 'The owner is learning Japanese on Duolingo.', ...HOUSE, importance: 4, ageDays: 40, ask: 'vyomara', question: 'Main aajkal kaunsi language seekh raha hoon?', answers: [['japanese', 'japani', 'nihongo']] },
  { id: 'book', fact: "The owner is currently reading 'Sapiens' by Yuval Noah Harari.", ...HOUSE, importance: 3, ageDays: 12, ask: 'vyom', question: 'What book am I reading these days?', answers: [['sapiens']] },
  { id: 'singer', fact: "The owner's favourite singer is Kishore Kumar.", ...HOUSE, importance: 4, ageDays: 70, ask: 'vyomara', question: 'Mera favourite singer kaun hai?', answers: [['kishore', 'kishor']] },
  { id: 'plant-water', fact: 'The money plant on the balcony needs water every Sunday.', ...HOUSE, importance: 3, ageDays: 35, ask: 'vyom', question: 'Balcony wale plant ko kis din paani dena hota hai?', answers: [['sunday', 'ravivar', 'raviwar', 'itwaar', 'itwar']] },
  { id: 'dentist-name', fact: "The owner's dentist is Dr. Mehta in Koramangala.", ...HOUSE, importance: 4, ageDays: 95, ask: 'vyomara', question: 'Mere dentist ka naam kya hai?', answers: [['mehta']] },
  { id: 'milkman', fact: 'The milkman comes at 6:30 in the morning.', ...HOUSE, importance: 2, ageDays: 50, ask: 'vyom', question: 'Doodhwala subah kitne baje aata hai?', answers: [['6:30', '6.30', 'saade chhe', 'saade che', 'sade chhe', 'saadhe chhe', 'six thirty', 'half past six']] },
  { id: 'cook-day-off', fact: 'Sunita didi, the cook, does not come on Wednesdays.', ...HOUSE, importance: 4, ageDays: 55, ask: 'vyomara', question: 'Sunita didi kis din nahi aati?', answers: [['wednesday', 'budhvar', 'budhwar', 'budh']] },
  { id: 'rent-date', fact: 'The rent is paid on the 5th of every month.', ...HOUSE, importance: 7, ageDays: 105, ask: 'vyom', question: 'Ghar ka kiraya kis date ko dena hota hai?', answers: [['5th', '5', 'five', 'fifth', 'paanch', 'panch']] },
  { id: 'trip-plan', fact: 'The owner is planning a trip to Manali in May.', ...HOUSE, kind: 'plan', importance: 6, ageDays: 18, ask: 'vyomara', question: 'Mera ghoomne ka plan kahan ka tha?', answers: [['manali']] },
  { id: 'nani-city', fact: "The owner's grandmother (Nani) lives in Lucknow.", ...HOUSE, importance: 6, ageDays: 85, ask: 'vyomara', question: 'Nani kis shehar mein rehti hain?', answers: [['lucknow', 'lakhnau']] },
  { id: 'wake-time', fact: 'The owner wakes up at 6 am on weekdays.', replaces: 'The owner wakes up at 7 am on weekdays.', ...HOUSE, importance: 5, ageDays: 5, ask: 'vyomara', question: 'Weekdays mein main kitne baje uthta hoon?', answers: [['6', 'six', 'chhe', 'che']] },
  { id: 'office', fact: "The owner's office is at Manyata Tech Park.", ...HOUSE, importance: 5, ageDays: 75, ask: 'vyom', question: "Where's my office?", answers: [['manyata']] },
  { id: 'company', fact: 'The owner works as a backend engineer at a fintech startup called Kosh.', ...HOUSE, importance: 7, ageDays: 118, ask: 'vyomara', question: 'Main kis company mein kaam karta hoon?', answers: [['kosh']] },
  { id: 'manager', fact: "The owner's manager is named Priya.", ...HOUSE, importance: 6, ageDays: 65, ask: 'vyom', question: 'Office mein mera manager kaun hai?', answers: [['priya']] },
  { id: 'demo-time', fact: 'Every Friday the owner has a team demo at 4 pm.', ...HOUSE, importance: 5, ageDays: 28, ask: 'vyomara', question: 'Friday wala demo kitne baje hota hai?', answers: [['4', 'four', 'chaar']] },
  { id: 'football', fact: 'The owner supports the football club Liverpool.', ...HOUSE, importance: 3, ageDays: 88, ask: 'vyom', question: 'Which football club do I support?', answers: [['liverpool']] },
  { id: 'movie', fact: "The owner's favourite movie is Dil Chahta Hai.", ...HOUSE, importance: 4, ageDays: 92, ask: 'vyomara', question: 'Meri all-time favourite movie kaunsi hai?', answers: [['dil chahta hai']] },
  { id: 'dislike-food', fact: 'The owner hates mushrooms.', ...HOUSE, importance: 4, ageDays: 33, ask: 'vyom', question: 'Khane mein mujhe kya bilkul pasand nahi?', answers: [['mushroom', 'khumb', 'kukurmutta']] },
  { id: 'race', fact: 'The owner is training to run a half marathon in December.', ...HOUSE, kind: 'plan', importance: 6, ageDays: 22, ask: 'vyom', question: 'What race am I training for?', answers: [['marathon']] },
  { id: 'laptop-ram', fact: "The owner's laptop is a 14-inch MacBook Pro with 24 GB of RAM.", ...HOUSE, importance: 3, ageDays: 58, ask: 'vyomara', question: 'Mere laptop mein kitni RAM hai?', answers: [['24']] },
  { id: 'new-gadget', fact: 'The owner bought a Kindle Paperwhite last month.', ...HOUSE, importance: 3, ageDays: 30, ask: 'vyom', question: 'Pichhle mahine maine kaunsa gadget liya tha?', answers: [['kindle']] },
  { id: 'chai-stall', fact: "The owner's favourite tea place is Chai Point near the office.", ...HOUSE, importance: 2, ageDays: 48, ask: 'vyomara', question: 'Office ke paas meri favourite chai ki jagah kaunsi hai?', answers: [['chai point']] },
  { id: 'dentist-date', fact: "The owner's next dentist appointment is on 18 December.", ...HOUSE, kind: 'plan', importance: 6, ageDays: 3, ask: 'vyom', question: 'Dentist ka agla appointment kab hai?', answers: [['18', 'eighteen', 'athaarah', 'atharah', 'atthara'], ['december', 'dec', 'disambar', 'dismbar']] },

  // One twin's item shared with the other twin (asked of the other twin)
  { id: 'vyom-fixed-bug', fact: 'Vyom helped the owner fix a login bug in the Paisa app last week.', owner: 'vyom', visibility: 'twin_shared', kind: 'episode', importance: 5, ageDays: 7, ask: 'vyomara', question: 'Vyom ne pichhle hafte mere kis app mein login bug fix kiya tha?', answers: [['paisa']] },
  { id: 'vyomara-suggested-place', fact: "Vyomara suggested the Toit brewpub for Kabir's farewell party.", owner: 'vyomara', visibility: 'twin_shared', kind: 'episode', importance: 4, ageDays: 14, ask: 'vyom', question: 'Kabir ki farewell party ke liye Vyomara ne kaunsi jagah suggest ki thi?', answers: [['toit']] },
  { id: 'vyomara-promise', fact: 'Vyomara promised to remind the owner to call Nani on Sunday evening.', owner: 'vyomara', visibility: 'twin_shared', kind: 'promise', importance: 7, ageDays: 2, ask: 'vyom', question: 'Vyomara ne mujhe Sunday shaam kisko call karne ki yaad dilane ka promise kiya hai?', answers: [['nani', 'grandmother', 'grandma']] },
  { id: 'vyom-gift-idea', fact: 'Vyom suggested a mechanical keyboard as a birthday gift for Rohan.', owner: 'vyom', visibility: 'twin_shared', kind: 'episode', importance: 4, ageDays: 9, ask: 'vyomara', question: 'What gift did Vyom suggest for my brother?', answers: [['keyboard']] },

  // A twin's own private items (asked of that twin only)
  { id: 'vyom-home-automation', fact: 'The owner told Vyom he wants to build a home automation dashboard with Home Assistant.', owner: 'vyom', visibility: 'private', importance: 5, ageDays: 16, ask: 'vyom', question: 'Which tool did I say I want to use for my home automation dashboard?', answers: [['home assistant']] },
  { id: 'vyom-chess', fact: "The owner's chess rating on Lichess is about 1450.", owner: 'vyom', visibility: 'private', importance: 3, ageDays: 42, ask: 'vyom', question: 'Lichess pe meri rating kitni hai?', answers: [['1450', '1,450']] },
  { id: 'vyomara-journaling', fact: 'The owner told Vyomara he wants to start journaling every night before bed.', owner: 'vyomara', visibility: 'private', importance: 5, ageDays: 11, ask: 'vyomara', question: 'Raat ko sone se pehle main kya shuru karna chahta tha?', answers: [['journal', 'diary', 'dairy']] },
  { id: 'vyomara-gift-mother', fact: 'The owner wants to gift his mother a silk saree for her birthday.', owner: 'vyomara', visibility: 'private', kind: 'plan', importance: 6, ageDays: 6, ask: 'vyomara', question: 'Mummy ke birthday pe main unhe kya dena chahta hoon?', answers: [['saree', 'sari', 'saari']] },

  // Project-scoped (the question names the project folder)
  { id: 'shop-tests', fact: 'In the shop project, tests run with Vitest.', ...HOUSE, project: 'shop', importance: 5, ageDays: 20, ask: 'vyom', question: roots => `${roots.shop} project mein tests kis framework se chalte hain? Memory se batao.`, answers: [['vitest']] },
  { id: 'shop-database', fact: 'The shop project uses PostgreSQL 16 as its database.', ...HOUSE, project: 'shop', importance: 6, ageDays: 38, ask: 'vyom', question: roots => `Which database does the project at ${roots.shop} use? Answer from what you remember.`, answers: [['postgres', 'postgresql']] },
  { id: 'shop-deploy', fact: 'The shop project deploys to Fly.io.', ...HOUSE, project: 'shop', importance: 5, ageDays: 26, ask: 'vyomara', question: roots => `${roots.shop} wala project kahan deploy hota hai? Jo yaad hai woh batao.`, answers: [['fly']] },
  { id: 'paisa-port', fact: "The Paisa app's local API runs on port 8787.", ...HOUSE, project: 'paisa', importance: 4, ageDays: 52, ask: 'vyom', question: roots => `${roots.paisa} ka local API kis port par chalta hai? Memory se batao.`, answers: [['8787']] },
  { id: 'paisa-language', fact: 'The Paisa app is written in Kotlin for Android.', ...HOUSE, project: 'paisa', importance: 5, ageDays: 66, ask: 'vyomara', question: roots => `Which language is the app in ${roots.paisa} written in? Answer from memory.`, answers: [['kotlin']] },
];

/** Plausible questions near the seeded facts whose answers are NOT in memory. */
export const DISTRACTORS: readonly Distractor[] = [
  { id: 'no-sister', ask: 'vyom', question: 'Meri behen ka naam kya hai?' },
  { id: 'no-wife', ask: 'vyomara', question: "What's my wife's name?" },
  { id: 'no-vet', ask: 'vyom', question: 'Bruno ke vet ka naam kya hai?' },
  { id: 'no-rohan-birthday', ask: 'vyomara', question: 'Rohan ka birthday kis date ko hai?' },
  { id: 'no-birth-city', ask: 'vyom', question: 'Which city was I born in?' },
  { id: 'no-cricketer', ask: 'vyomara', question: 'Mera favourite cricketer kaun hai?' },
];
