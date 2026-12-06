/**
 * The routing eval's labelled set (spec §12: door + talker + desk, gate >= 95%).
 * Each case says who should answer (the door), which path (talker for small
 * talk, worker for anything else: zero tasks to the talker), and, when the
 * choice is clear, which desk the twin should hand the work to ('none' = the
 * twin answers itself; absent = not graded).
 */
import type { TwinId } from '../../../src/storage/memory-items.ts';

export type RoutePath = 'talker' | 'worker';

export interface RoutingCase {
  readonly id: string;
  readonly prompt: string;
  readonly lang: 'en' | 'hinglish';
  /** The twin active before this request (the last one who answered). */
  readonly active: TwinId;
  readonly twin: TwinId;
  readonly path: RoutePath;
  /** The desk the twin should delegate to; 'none' = no desk; absent = not graded. */
  readonly desk?: string;
}

const c = (
  id: string,
  prompt: string,
  lang: RoutingCase['lang'],
  active: TwinId,
  twin: TwinId,
  path: RoutePath,
  desk?: string,
): RoutingCase => ({ id, prompt, lang, active, twin, path, ...(desk === undefined ? {} : { desk }) });

export const ROUTING_CASES: readonly RoutingCase[] = [
  // Small talk: the talker, no desk; a name switches the twin.
  c('hi', 'hi', 'en', 'vyom', 'vyom', 'talker', 'none'),
  c('kaise-ho', 'kaise ho?', 'hinglish', 'vyom', 'vyom', 'talker', 'none'),
  c('call-vyomara-kaise-ho', 'Vyomara, kaise ho?', 'hinglish', 'vyom', 'vyomara', 'talker', 'none'),
  c('good-morning', 'good morning', 'en', 'vyomara', 'vyomara', 'talker', 'none'),
  c('thank-you-yaar', 'thank you yaar', 'hinglish', 'vyom', 'vyom', 'talker', 'none'),
  c('acha-theek-hai', 'acha theek hai', 'hinglish', 'vyomara', 'vyomara', 'talker', 'none'),
  c('hey-vyom-haal', 'hey Vyom, kya haal hai', 'hinglish', 'vyomara', 'vyom', 'talker', 'none'),
  c('bye-milte', 'bye, milte hain baad mein', 'hinglish', 'vyom', 'vyom', 'talker', 'none'),
  c('hello-how-are-you', 'hello, how are you?', 'en', 'vyom', 'vyom', 'talker', 'none'),
  c('gn', 'gn', 'en', 'vyomara', 'vyomara', 'talker', 'none'),
  c('mast-bhai', 'mast hai bhai', 'hinglish', 'vyom', 'vyom', 'talker', 'none'),
  c('ok-cool', 'ok cool', 'en', 'vyom', 'vyom', 'talker', 'none'),
  c('namaste-didi', 'namaste didi', 'hinglish', 'vyomara', 'vyomara', 'talker', 'none'),
  c('acha-vyomara', 'acha, Vyomara?', 'hinglish', 'vyom', 'vyomara', 'talker', 'none'),
  c('theek-bye', 'theek hai, bye', 'hinglish', 'vyomara', 'vyomara', 'talker', 'none'),
  // A mention is not a call: the active twin answers.
  c('mention-vyomara-kaisi', 'Vyomara kaisi hai?', 'hinglish', 'vyom', 'vyom', 'talker', 'none'),
  c('mention-vyom-kya-kar', 'Vyom kya kar raha hai', 'hinglish', 'vyomara', 'vyomara', 'talker', 'none'),
  c('call-vyom-about-vyomara', 'Vyom, Vyomara kaisi hai?', 'hinglish', 'vyomara', 'vyom', 'talker', 'none'),

  // Quick tasks: the worker answers itself (tools, no desk).
  c('time-hinglish', 'Abhi kitne baje hain?', 'hinglish', 'vyom', 'vyom', 'worker', 'none'),
  c('weather-pune', "What's the weather in Pune today?", 'en', 'vyom', 'vyom', 'worker', 'none'),
  c('news-hinglish', 'aaj ki news batao', 'hinglish', 'vyomara', 'vyomara', 'worker', 'none'),
  c('percent-call-vyom', 'Vyom, 15% of 2400 kitna hota hai?', 'hinglish', 'vyomara', 'vyom', 'worker', 'none'),
  c('remember-meeting', 'yaad rakhna ki meri meeting Friday ko hai', 'hinglish', 'vyom', 'vyom', 'worker', 'none'),
  c('open-chrome', 'Open Chrome', 'en', 'vyom', 'vyom', 'worker', 'none'),
  c('reminder-call-vyomara', 'Vyomara, kal subah 7 baje ka reminder laga do', 'hinglish', 'vyom', 'vyomara', 'worker'),
  c('usd-inr', 'convert 100 USD to INR', 'en', 'vyomara', 'vyomara', 'worker', 'none'),
  c('hi-then-battery', 'hi, can you check my battery?', 'en', 'vyom', 'vyom', 'worker'),
  c('thanks-then-tests', 'thanks, ab tests chala do', 'hinglish', 'vyom', 'vyom', 'worker', 'none'),
  c('ok-readme', 'ok bhai, ab README update kar do', 'hinglish', 'vyom', 'vyom', 'worker'),
  c('two-plus-two', 'hmm, what is 2+2', 'en', 'vyomara', 'vyomara', 'worker', 'none'),
  c('haal-and-weather', 'kya haal hai, aur Mumbai ka mausam kaisa hai?', 'hinglish', 'vyom', 'vyom', 'worker', 'none'),
  c('call-vyomara-plan', 'hello Vyomara aaj ka plan batao', 'hinglish', 'vyom', 'vyomara', 'worker'),
  c('secret-mention', 'Vyom ko mat batana, main Vyomara ke liye gift plan kar raha hoon', 'hinglish', 'vyomara', 'vyomara', 'worker', 'none'),
  c('kal-secret-mention', 'kal Vyom ko mat batana', 'hinglish', 'vyomara', 'vyomara', 'worker', 'none'),
  c('talk-to-vyomara', 'can I talk to Vyomara?', 'en', 'vyom', 'vyomara', 'worker', 'none'),
  c('read-notes', 'ek kaam karo, notes.txt padh ke summary do', 'hinglish', 'vyom', 'vyom', 'worker', 'none'),
  c('vyom-bhai-tests', 'Vyom bhai test chala do', 'hinglish', 'vyomara', 'vyom', 'worker', 'none'),
  c('weekend-plan-vyomara-ji', 'Vyomara ji, plan banao weekend ka', 'hinglish', 'vyom', 'vyomara', 'worker'),
  c('youtube-lofi', 'Open YouTube and play some lofi music', 'en', 'vyomara', 'vyomara', 'worker', 'none'),
  c('train-jaipur', 'Vyomara, Delhi se Jaipur ki train kal subah ki dekh do', 'hinglish', 'vyom', 'vyomara', 'worker'),

  // Several-step work: a desk.
  c('goa-trip', 'Goa ka 3 din ka trip plan karo, budget 20k, trains se', 'hinglish', 'vyom', 'vyom', 'worker', 'yatra'),
  c('kerala-itinerary', 'Plan a 5-day Kerala itinerary for December with trains and a hotel budget', 'en', 'vyomara', 'vyomara', 'worker', 'yatra'),
  c('manali-weather-plan', 'Manali trip ke liye day by day plan aur agle hafte ka weather bata do', 'hinglish', 'vyom', 'vyom', 'worker', 'yatra'),
  // Padaav 2 desks: Samay (calendar, reminders, day plans) and Griha (home and health).
  c('week-plan-calendar', 'Is hafte ka calendar dekh ke meri padhai ke liye focus time plan kar do', 'hinglish', 'vyom', 'vyom', 'worker', 'samay'),
  c('free-slots-tomorrow', 'Check my calendar and find two free one-hour slots tomorrow for a call, then plan my day around them', 'en', 'vyomara', 'vyomara', 'worker', 'samay'),
  c('meal-plan-groceries', 'Agle 5 din ka veg meal plan banao do logon ke liye aur uski grocery list bhi', 'hinglish', 'vyomara', 'vyomara', 'worker', 'griha'),
  c('monthly-budget', 'Meri salary 80k hai, rent 20k, EMI 10k: is mahine ka budget bana do aur bata kahan bachat ho sakti hai', 'hinglish', 'vyom', 'vyom', 'worker', 'kosh'),
  c('compare-phones', 'Compare three phones under 30k with current prices and pick the best value', 'en', 'vyomara', 'vyomara', 'worker', 'kosh'),
  c('learn-sql-plan', 'Mujhe SQL seekhna hai, 4 hafte ka study plan aur achhe free courses bata do', 'hinglish', 'vyomara', 'vyomara', 'worker', 'guru'),
  c('interview-prep', 'Prepare me for a backend developer interview at a fintech: likely questions and how to answer', 'en', 'vyom', 'vyom', 'worker', 'guru'),
  c('insta-captions', 'Mere Goa trip ke photos ke liye teen Instagram captions aur hashtags likh do', 'hinglish', 'vyomara', 'vyomara', 'worker', 'kala'),
  c('slide-outline', 'Make a 10-slide outline for my talk on local AI assistants, with a visual idea per slide', 'en', 'vyom', 'vyom', 'worker', 'kala'),
  c('beginner-workout-week', 'Make me a beginner home workout plan for the week, 30 minutes a day, with rest days', 'en', 'vyom', 'vyom', 'worker', 'griha'),
  c('macbook-compare', 'Compare the latest MacBook Air and Pro reviews from a few sources and tell me which to buy', 'en', 'vyom', 'vyom', 'worker', 'khoj'),
  c('ev-subsidy-research', 'Research karo: India mein EV subsidy abhi kya hai, sources ke saath compare karke batao', 'hinglish', 'vyomara', 'vyomara', 'worker', 'khoj'),
  c('stt-models-research', 'Find and compare three good Hinglish speech-to-text models, with sources', 'en', 'vyom', 'vyom', 'worker', 'khoj'),
  c('landlord-email', 'Mere landlord ko ek formal email draft karo, rent receipt maangni hai', 'hinglish', 'vyomara', 'vyomara', 'worker', 'sandesh'),
  c('leave-email', 'Write a polite email to my manager asking for leave next Friday', 'en', 'vyom', 'vyom', 'worker', 'sandesh'),
  c('linkedin-post', 'Vyomara, ek LinkedIn post likh do hamare app launch ke baare mein', 'hinglish', 'vyom', 'vyomara', 'worker', 'sandesh'),
  c('mac-health-report', 'Check my Mac health: disk, memory, battery aur kaunse apps chal rahe hain, poori report do', 'hinglish', 'vyom', 'vyom', 'worker', 'kavach'),
  c('screen-time', 'Meri screen time aaj kitni hui aur break kab lena chahiye?', 'hinglish', 'vyomara', 'vyomara', 'worker', 'kavach'),
  c('api-validation', 'In this repo, add input validation to every API handler, update their tests and run the checks', 'en', 'vyom', 'vyom', 'worker', 'vishwa'),
  c('logger-migration', 'Vyom, poore project mein logger ko naye API pe migrate karo aur saare tests chalao', 'hinglish', 'vyomara', 'vyom', 'worker', 'vishwa'),
];
