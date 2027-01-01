import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  MBScriptBlueprint,
  MBPillar,
  MBEpic,
  MBHookMood,
  MBSourceType,
  MBMoodThemeId,
  MBDurationSec,
  MBShotType,
  MBCameraMotion,
  MBTransition,
  MBCropPreset,
} from '../src/shared/mbRahasyaTypes';
import {
  DOC_RENDER_TEMPLATES,
  isDocTemplateCompatibleWithTone,
  matchDocRenderTemplatesForStory,
  type DocRenderTemplate,
} from '../src/shared/docRenderTemplates';
import {
  THUMBNAIL_STYLES_52,
  THUMBNAIL_PALETTES,
  isThumbnailStyleCompatibleWithStory,
  type ThumbnailStyleSpec,
} from '../src/shared/thumbnailStyles52';
import {
  classifyNarrativeTone,
  resolveQualityContractProfile,
} from '../src/shared/qualityContracts';
import {
  computeBoldTextCardLayoutBox,
  computeDataGraphicLayoutBox,
  computeIconCalloutLayoutBox,
  computeLowerThirdLayoutBox,
  doBoxesOverlap,
} from '../src/server/services/mb_hyperframes_compositions';
import {
  computeWcagContrastRatio,
  certifyTemplateMatrix,
} from '../src/server/services/template_certification_service';
import {
  buildStoryCreativeDirection,
  type StoryCreativeDirection,
} from '../src/server/services/mb_creative_director';
import { lintScriptPrompts } from '../src/server/services/prompt_linter_service';
import { MOTION_PROFILES } from '../src/shared/motionProfiles';
import { OPENING_TYPES } from '../src/shared/docRenderTemplates';

// --- 100 DIVERSE FINANCIAL DOCUMENTARY STORY BLUEPRINTS SYNTHESIZER ---

interface StorySeedSpec {
  id: number;
  title: string;
  titleHinglish: string;
  epic: MBEpic;
  pillar: MBPillar;
  language: 'hi' | 'hinglish';
  sourceType: MBSourceType;
  sourceRef: string;
  yearTag: string;
  hookMood: MBHookMood;
  themeId: MBMoodThemeId;
  characters: string[];
  summary: string;
  hookSpoken: string;
  conceptBreakdown: string;
  durationSec: MBDurationSec;
}

const PILLARS_LIST: MBPillar[] = [
  'scams_and_frauds',
  'market_crashes',
  'banking_and_currency',
  'corporate_empires',
  'startups_entrepreneurs',
  'middle_class_money',
  'money_psychology',
  'india_finance',
  'billionaire_stories',
  'wealth_and_power',
  'generational_wealth',
  'corporate_wars',
  'rags_to_riches',
  'financial_history',
  'hidden_money_truths',
];

const RAW_100_STORY_SEEDS: StorySeedSpec[] = [
  // 1-10: Scams & Frauds
  {
    id: 1,
    title: '1992 हर्षद मेहता बैंक रसीद घोटाला',
    titleHinglish: '1992 Harshad Mehta Bank Receipt Scam',
    epic: 'india',
    pillar: 'scams_and_frauds',
    language: 'hi',
    sourceType: 'historical_archive',
    sourceRef: 'JPC Report 1992 & RBI Archives',
    yearTag: '1991–1992',
    hookMood: 'twist',
    themeId: 'dalal_indigo',
    characters: ['Harshad Mehta', 'dalal_street'],
    summary: 'फर्जी बैंक रसीदों (BRs) के दम पर बैंकों का ₹4,000 करोड़ शेयर बाजार में लगाया गया और फिर ऐतिहासिक क्रैश हुआ।',
    hookSpoken: 'क्या एक कागज़ की बैंक रसीद ₹4,000 करोड़ का पूरा बाज़ार हिला सकती है?',
    conceptBreakdown: 'बैंक रसीद (BR): जब एक बैंक दूसरे से सरकारी बॉन्ड खरीदता था, तो बिना बॉन्ड डिलीवरी के सिर्फ रसीद दी जाती थी जिसका गलत इस्तेमाल हुआ।',
    durationSec: 60,
  },
  {
    id: 2,
    title: 'सत्यम 2009: ₹7,136 करोड़ की फ़र्ज़ी बैलेंस शीट',
    titleHinglish: 'Satyam 2009: Fake Fixed Deposits of Rs 7136 Cr',
    epic: 'india',
    pillar: 'scams_and_frauds',
    language: 'hi',
    sourceType: 'public_filing',
    sourceRef: 'SEBI Investigation Order & Ramalinga Raju Confession',
    yearTag: '2008–2009',
    hookMood: 'shock' as MBHookMood,
    themeId: 'crisis_crimson',
    characters: ['Ramalinga Raju', 'sebi_investigator'],
    summary: 'भारत की चौथी सबसे बड़ी IT कंपनी के चेयरमैन ने माना कि 90% कैश बैलेंस महज़ कागज़ी कल्पना थी।',
    hookSpoken: 'जो बैंक बैलेंस शीट पर ₹5,000 करोड़ दिखा रहा था, असल में खाते में सिर्फ ₹321 करोड़ थे।',
    conceptBreakdown: 'कुक्ड बुक्स (Cooked Books): फर्जी इनवॉइस और नकली बैंक फिक्स्ड डिपॉजिट बनाकर मुनाफे को कई गुना बढ़ा-चढ़ाकर दिखाना।',
    durationSec: 90,
  },
  {
    id: 3,
    title: 'बर्नी मैडॉफ: $65 बिलियन का वॉल स्ट्रीट पोंजी घोटाला',
    titleHinglish: 'Bernie Madoff: The $65 Billion Wall Street Ponzi',
    epic: 'crises',
    pillar: 'scams_and_frauds',
    language: 'hinglish',
    sourceType: 'investigative_report',
    sourceRef: 'US SEC Madoff Investigation 2009',
    yearTag: '1990–2008',
    hookMood: 'twist',
    themeId: 'wallstreet_obsidian',
    characters: ['Bernie Madoff', 'sec_investigator'],
    summary: 'NASDAQ ke purane chairman ne 40 saal tak duniya ke sabse bade ameer logon aur banks ko dhokha diya.',
    hookSpoken: 'Kaise ek Wall Street legend ne bina ek bhi share khareede 20 saal tak steady 10% return dikhaya?',
    conceptBreakdown: 'Ponzi Scheme: Naye investors ke paise se purane investors ko "return" dena, jab tak naya paisa aana band na ho jaye.',
    durationSec: 120,
  },
  {
    id: 4,
    title: 'PNB नीरव मोदी कांड: ₹14,000 करोड़ का LoU फ्रॉड',
    titleHinglish: 'PNB Nirav Modi Scam: Rs 14000 Cr LoU Fraud',
    epic: 'india',
    pillar: 'scams_and_frauds',
    language: 'hi',
    sourceType: 'central_bank_record',
    sourceRef: 'CBI Chargesheet & Punjab National Bank Filing',
    yearTag: '2011–2018',
    hookMood: 'question',
    themeId: 'crisis_crimson',
    characters: ['Nirav Modi', 'pnb_manager'],
    summary: 'स्विफ्ट (SWIFT) मैसेजिंग सिस्टम को बैंक के कोर बैंकिंग सॉफ्टवेयर (CBS) से अलग रखकर 7 साल तक नकली गारंटी बांटी गईं।',
    hookSpoken: 'बिना किसी रिकॉर्ड के सरकारी बैंक ने 7 साल तक 14 हज़ार करोड़ की गारंटी कैसे दे दी?',
    conceptBreakdown: 'लेटर ऑफ अंडरटेकिंग (LoU): एक बैंक विदेशी बैंक को गारंटी देता है कि अगर आयातक पैसे नहीं चुकाएगा तो हम चुकाएंगे।',
    durationSec: 90,
  },
  {
    id: 5,
    title: 'वायरकार्ड: जर्मनी के सबसे बड़े फिनटेक का रहस्यमयी अंत',
    titleHinglish: 'Wirecard Scandal: The 1.9 Billion Euro Black Hole',
    epic: 'crises',
    pillar: 'scams_and_frauds',
    language: 'hinglish',
    sourceType: 'investigative_report',
    sourceRef: 'Financial Times Dan McCrum Dossier & BaFin Inquiry',
    yearTag: '2019–2020',
    hookMood: 'shock' as MBHookMood,
    themeId: 'archive_slate',
    characters: ['Markus Braun', 'Jan Marsalek'],
    summary: 'DAX 30 index ki sabse chamakti fintech company ke paas 1.9 billion euros the hi nahi—sab Philippines ke fake escrow accounts the.',
    hookSpoken: 'Audit firms 10 saal tak us bank account ko verify kyu nahi kar paayi jo exist hi nahi karta tha?',
    conceptBreakdown: 'Third-Party Acquirer Fraud: Kisi doosre desh ke fake partners ke naam par billing transactions register karna.',
    durationSec: 120,
  },
  {
    id: 6,
    title: 'केतन पारेख 2001: K-10 स्टॉक्स का सिंडिकेट क्रैश',
    titleHinglish: 'Ketan Parekh 2001: The K-10 Bubble Collapse',
    epic: 'india',
    pillar: 'scams_and_frauds',
    language: 'hi',
    sourceType: 'historical_archive',
    sourceRef: 'Joint Parliamentary Committee Report 2002',
    yearTag: '1999–2001',
    hookMood: 'twist',
    themeId: 'dalal_indigo',
    characters: ['Ketan Parekh', 'madhavpura_bank'],
    summary: 'माधवपुरा मर्केंटाइल को-ऑपरेटिव बैंक से ₹800 करोड़ का पे-ऑर्डर जारी करवाकर 10 पसंदीदा टेक शेयरों को कृत्रिम रूप से आसमान पर पहुंचाया गया।',
    hookSpoken: 'जब एक ट्रेडर ने पूरे स्टॉक एक्सचेंज को अपने 10 शेयरों की उंगलियों पर नचा दिया।',
    conceptBreakdown: 'सर्कुलर ट्रेडिंग (Circular Trading): कई खातों के बीच आपस में ही शेयर घुमाकर वॉल्यूम और भाव को नकली तरीके से बढ़ाना।',
    durationSec: 60,
  },
  {
    id: 7,
    title: 'एनरॉन 2001: स्पेशल पर्पस व्हीकल्स से छिपाया कर्ज़',
    titleHinglish: 'Enron Collapse: Hiding Billions in Off-Balance SPVs',
    epic: 'crises',
    pillar: 'scams_and_frauds',
    language: 'hinglish',
    sourceType: 'public_filing',
    sourceRef: 'US SEC Powers Committee Report 2002',
    yearTag: '2001',
    hookMood: 'strange' as MBHookMood,
    themeId: 'wallstreet_obsidian',
    characters: ['Kenneth Lay', 'Jeffrey Skilling'],
    summary: 'America ki sabse admired energy company ne "Mark to Market" accounting se bhavishya ke kalpanik munafey aaj hi book kar liye.',
    hookSpoken: 'Aakhir 60 billion dollar ki company 24 dino ke andar zero par kaise aa gayi?',
    conceptBreakdown: 'Special Purpose Vehicle (SPV): Ek alag legal entity banakar company ka saara bhari karz main balance sheet se gayab kar dena.',
    durationSec: 90,
  },
  {
    id: 8,
    title: 'थेरानोस: एलिजाबेथ होम्स की एक बूंद खून की धोखाधड़ी',
    titleHinglish: 'Theranos: The Fraud of Edison Blood Testing',
    epic: 'empires',
    pillar: 'scams_and_frauds',
    language: 'hi',
    sourceType: 'investigative_report',
    sourceRef: 'John Carreyrou Bad Blood & SEC vs Holmes 2018',
    yearTag: '2014–2018',
    hookMood: 'shock' as MBHookMood,
    themeId: 'crisis_crimson',
    characters: ['Elizabeth Holmes', 'Tyler Shultz'],
    summary: '$9 बिलियन की वैल्यूएशन वाली मेडिकल मशीन एडिसन असल में सीमेंस की पुरानी मशीनों से टेस्ट करती थी।',
    hookSpoken: 'सिलिकॉन वैली के सबसे बड़े निवेशकों ने बिना मशीन देखे 700 मिलियन डॉलर कैसे लगा दिए?',
    conceptBreakdown: 'वेपरवेयर (Vaporware): ऐसा उत्पाद जिसका प्रचार तो हो लेकिन असलियत में वह काम ही न करता हो।',
    durationSec: 90,
  },
  {
    id: 9,
    title: 'शारदा चिट फंड घोटाला: पश्चिम बंगाल का ₹2,500 करोड़ संकट',
    titleHinglish: 'Saradha Chit Fund Scam: 1.7 Million Small Depositors',
    epic: 'india',
    pillar: 'scams_and_frauds',
    language: 'hi',
    sourceType: 'investigative_report',
    sourceRef: 'SEBI Enforcement Directorate Inquiry 2013',
    yearTag: '2008–2013',
    hookMood: 'emotional',
    themeId: 'crisis_crimson',
    characters: ['Sudipta Sen', 'sharda_agent'],
    summary: '17 लाख गरीब ग्रामीणों की छोटी-छोटी जमापूंजी को 30% रिटर्न का लालच देकर अखबार और टीवी चैनलों में फूंक दिया गया।',
    hookSpoken: 'गाँव के 17 लाख परिवारों ने अपनी ज़िंदगी भर की बचत उस कंपनी को क्यों सौंप दी?',
    conceptBreakdown: 'कलेक्टिव इन्वेस्टमेंट स्कीम (CIS): बिना SEBI रजिस्ट्रेशन के लाखों लोगों से पैसा इकट्ठा करके पोंजी की तरह घुमाना।',
    durationSec: 60,
  },
  {
    id: 10,
    title: 'FTX क्रिप्टो क्रैश: सैम बैंकमैन-फ्राइड का $8B गायब',
    titleHinglish: 'FTX Crash: SBF and the Alameda Backdoor',
    epic: 'crises',
    pillar: 'scams_and_frauds',
    language: 'hinglish',
    sourceType: 'public_filing',
    sourceRef: 'US Bankruptcy Court Delaware Case 22-11068',
    yearTag: '2022',
    hookMood: 'shock' as MBHookMood,
    themeId: 'wallstreet_obsidian',
    characters: ['Sam Bankman-Fried', 'John J Ray III'],
    summary: 'Crypto exchange par rakha users ka $8 billion customer funds Alameda Research ke risky trades me lagaya gaya.',
    hookSpoken: '32 billion dollar ka crypto titan 72 ghante ke andar bank run me kaise mit gaya?',
    conceptBreakdown: 'Commingling Funds: Exchange par rakhe customer deposits ko apni trading firm ke घाटे bharne ke liye bina permission use karna.',
    durationSec: 90,
  },

  // 11-20: Market Crashes
  {
    id: 11,
    title: '1929 महामंदी: वॉल स्ट्रीट पर 4 दिनों का प्रलय',
    titleHinglish: '1929 Great Crash: Black Tuesday on Wall Street',
    epic: 'crises',
    pillar: 'market_crashes',
    language: 'hi',
    sourceType: 'historical_archive',
    sourceRef: 'Federal Reserve Board Historical Series & Galbraith',
    yearTag: '1929',
    hookMood: 'urgent' as MBHookMood,
    themeId: 'wallstreet_obsidian',
    characters: ['wall_street_trader', 'richard_whitney'],
    summary: 'मार्जिन ट्रेडिंग पर खरीदे गए शेयरों के दाम गिरने से जब बैंकों ने पैसे मांगे, तो पूरा वित्तीय ढांचा भरभरा कर गिर गया।',
    hookSpoken: 'जब 90% कर्ज़ पर शेयर खरीदने की दीवानगी ने दुनिया की सबसे बड़ी अर्थव्यवस्था को घुटनों पर ला दिया।',
    conceptBreakdown: 'मार्जिन कॉल (Margin Call): जब ब्रोकर शेयर के भाव गिरने पर निवेशक से तुरंत नकद मांगता है, न मिलने पर शेयर जबरन बेच देता है।',
    durationSec: 90,
  },
  {
    id: 12,
    title: '2008 लेहमैन ब्रदर्स पतन: सबप्राइम मॉर्गेज का महाविस्फोट',
    titleHinglish: 'Lehman Brothers 2008: Subprime Mortgage Meltdown',
    epic: 'crises',
    pillar: 'market_crashes',
    language: 'hinglish',
    sourceType: 'central_bank_record',
    sourceRef: 'Financial Crisis Inquiry Commission (FCIC) Report',
    yearTag: '2007–2008',
    hookMood: 'urgent' as MBHookMood,
    themeId: 'crisis_crimson',
    characters: ['Dick Fuld', 'Henry Paulson'],
    summary: '158 saal purana Wall Street bank zero credit-rating wale ghar ke karzon par bane derivatives ke niche dab kar khatam ho gaya.',
    hookSpoken: 'Kaise Florida ke ek aam makan ke default ne Tokyo aur London ke banks ko hila diya?',
    conceptBreakdown: 'Collateralized Debt Obligation (CDO): Hazaron bekar subprime loans ko ek sath pack karke AAA rating dila kar bechna.',
    durationSec: 120,
  },
  {
    id: 13,
    title: '1987 ब्लैक मंडे: कंप्यूटर ट्रेडिंग का पहला महाक्रैश',
    titleHinglish: 'Black Monday 1987: Algorithmic Panic on Wall Street',
    epic: 'crises',
    pillar: 'market_crashes',
    language: 'hi',
    sourceType: 'historical_archive',
    sourceRef: 'Brady Commission Report on 1987 Market Break',
    yearTag: '1987',
    hookMood: 'shock' as MBHookMood,
    themeId: 'wallstreet_obsidian',
    characters: ['floor_trader', 'brady_commission'],
    summary: 'एक ही दिन में डाउ जोन्स 22.6% गिर गया। ऑटोमेटेड "पोर्टफोलियो इंश्योरेंस" अल्गोरिदम ने खुद ही बाज़ार को खाई में धकेल दिया।',
    hookSpoken: 'इतिहास का वह काला सोमवार जब कंप्यूटरों ने खुद ही अपने आप को बेचकर बाज़ार गिरा दिया।',
    conceptBreakdown: 'सर्किट ब्रेकर (Circuit Breaker): भारी गिरावट पर ट्रेडिंग को कुछ देर रोकने का नियम, जो 1987 के बाद ही बनाया गया।',
    durationSec: 60,
  },
  {
    id: 14,
    title: 'डॉट-कॉम क्रैश 2000: सिलिकॉन वैली का 5 ट्रिलियन डॉलर का बुलबुला',
    titleHinglish: 'Dot-Com Bust 2000: When Pets.com Went to Zero',
    epic: 'empires',
    pillar: 'market_crashes',
    language: 'hinglish',
    sourceType: 'historical_archive',
    sourceRef: 'NASDAQ Composite Archives & SEC Historical Filings',
    yearTag: '1999–2002',
    hookMood: 'twist',
    themeId: 'archive_slate',
    characters: ['tech_ceo', 'venture_capitalist'],
    summary: 'Bina kisi munafey wali .com companiyon ki valuation billions me pahuchi, aur fir 78% NASDAQ crash ho gaya.',
    hookSpoken: 'Jo company har $100 ki bikri par $150 gawa rahi thi, uski market value $2 billion kaise ho gayi?',
    conceptBreakdown: 'Price to Sales Bubble: Profit ko bhoolkar sirf website ke "eyeballs" aur traffic par companiyon ko rate karna.',
    durationSec: 90,
  },
  {
    id: 15,
    title: '1997 एशियाई वित्तीय संकट: जब थाई बात और कोरियाई वोन ढह गए',
    titleHinglish: '1997 Asian Financial Crisis: Currency Contagion',
    epic: 'crises',
    pillar: 'market_crashes',
    language: 'hi',
    sourceType: 'central_bank_record',
    sourceRef: 'IMF World Economic Outlook Dec 1997',
    yearTag: '1997',
    hookMood: 'urgent' as MBHookMood,
    themeId: 'crisis_crimson',
    characters: ['imf_negotiator', 'central_banker'],
    summary: 'विदेशी कर्ज़ पर टिके "एशियन टाइगर्स" की मुद्रा पर जब सट्टेबाजों ने हमला किया, तो विदेशी मुद्रा भंडार खाली हो गया।',
    hookSpoken: 'तीन हफ़्तों में एक पूरे क्षेत्र की अमीर मुद्राएँ रद्दी का कागज़ कैसे बन गईं?',
    conceptBreakdown: 'करेंसी पेग (Currency Peg): अपनी मुद्रा को अमेरिकी डॉलर के भाव से जबरन बांधे रखना जब तक विदेशी रिज़र्व खत्म न हो जाए।',
    durationSec: 90,
  },
  {
    id: 16,
    title: 'मार्च 2020 कोविड क्रैश: 40 मिनट में 3 सर्किट ब्रेकर',
    titleHinglish: 'March 2020 Covid Flash Crash: Global Liquidity Freeze',
    epic: 'india',
    pillar: 'market_crashes',
    language: 'hi',
    sourceType: 'central_bank_record',
    sourceRef: 'RBI Financial Stability Report July 2020',
    yearTag: '2020',
    hookMood: 'shock' as MBHookMood,
    themeId: 'dalal_indigo',
    characters: ['retail_investor', 'rbi_governor'],
    summary: 'वैश्विक लॉकडाउन की आहट पर विदेशी निवेशकों ने भारतीय बाज़ार से अरबों डॉलर निकाले और सेंसेक्स 30% गिर गया।',
    hookSpoken: 'जब बाज़ार में हर कोई बेचना चाहता था लेकिन खरीदने वाला एक भी खरीदार नहीं बचा।',
    conceptBreakdown: 'लिक्विडिटी फ्रीज (Liquidity Freeze): जब नकद की इतनी किल्लत हो जाए कि सोने और सरकारी बॉन्ड के भाव भी गिरने लगें।',
    durationSec: 60,
  },
  {
    id: 17,
    title: 'सिलिकॉन वैली बैंक 2023: इतिहास का पहला स्मार्टफोन बैंक रन',
    titleHinglish: 'Silicon Valley Bank 2023: The $42B 10-Hour Bank Run',
    epic: 'crises',
    pillar: 'market_crashes',
    language: 'hinglish',
    sourceType: 'central_bank_record',
    sourceRef: 'Federal Reserve Review of SVB Supervision 2023',
    yearTag: '2023',
    hookMood: 'urgent' as MBHookMood,
    themeId: 'wallstreet_obsidian',
    characters: ['Greg Becker', 'startup_founder'],
    summary: 'WhatsApp groups aur Twitter ke jariye tech founders ne ek hi din me $42 billion nikalne ki request daal di.',
    hookSpoken: '10 ghante ke andar $42 billion ka withdrawal! Aakhir digital bank run kitna khatarnak hai?',
    conceptBreakdown: 'Duration Risk: Saste zamaane me khareede gaye lambi muddat ke Treasury bonds ka interest rate badhne par bhari nuksan.',
    durationSec: 90,
  },
  {
    id: 18,
    title: 'जापान 1989 एसेट बबल: जब टोक्यो पैलेस पूरे कैलिफोर्निया से महंगा था',
    titleHinglish: 'Japan 1989 Bubble: Lost Decades of Deflation',
    epic: 'empires',
    pillar: 'market_crashes',
    language: 'hi',
    sourceType: 'historical_archive',
    sourceRef: 'Bank of Japan Archives & Nikkei 225 Records',
    yearTag: '1989–1990',
    hookMood: 'strange' as MBHookMood,
    themeId: 'archive_slate',
    characters: ['japanese_banker', 'real_estate_speculator'],
    summary: 'टोक्यो के शाही महल की ज़मीन की कीमत पूरे कैलिफोर्निया राज्य की कुल ज़मीन से ज़्यादा आंकी गई थी, फिर निक्केई 80% गिरा।',
    hookSpoken: 'क्या एक शहर की ज़मीन पूरे देश के बराबर महंगी हो सकती है?',
    conceptBreakdown: 'खोया हुआ दशक (Lost Decades): बबल फूटने के बाद दशकों तक कर्ज़ चुकाने में फंसी अर्थव्यवस्था जहां विकास रुक जाता है।',
    durationSec: 90,
  },
  {
    id: 19,
    title: 'गेमस्टॉप 2021 शॉर्ट स्क्वीज़: रेडिट रिटेलर्स बनाम हेज फंड्स',
    titleHinglish: 'GameStop 2021: Reddit WallStreetBets Short Squeeze',
    epic: 'crises',
    pillar: 'market_crashes',
    language: 'hinglish',
    sourceType: 'investigative_report',
    sourceRef: 'US SEC Staff Report on Equity and Options Market 2021',
    yearTag: '2021',
    hookMood: 'twist',
    themeId: 'wallstreet_obsidian',
    characters: ['Keith Gill', 'Melvin Capital Gabe Plotkin'],
    summary: 'Reddit par aam logon ne milkar Melvin Capital ke 140% shorted share GameStop ko $4 se $480 par pahucha diya.',
    hookSpoken: 'Kaise aam retail investors ne Wall Street ke multi-billion dollar hedge fund ko ghutno par la diya?',
    conceptBreakdown: 'Short Squeeze: Jab short sellers ko share ka bhav badhne par apna nuksan rokne ke liye khud mehange daam par share khareedna pade.',
    durationSec: 90,
  },
  {
    id: 20,
    title: '1720 साउथ सी बबल: जब आइजैक न्यूटन ने अपनी पूंजी गवाई',
    titleHinglish: '1720 South Sea Bubble: Isaac Newton Lost His Fortune',
    epic: 'crises',
    pillar: 'market_crashes',
    language: 'hi',
    sourceType: 'historical_archive',
    sourceRef: 'Bank of England Archives 1720 & Parliamentary Acts',
    yearTag: '1720',
    hookMood: 'twist',
    themeId: 'archive_slate',
    characters: ['Isaac Newton', 'John Blunt'],
    summary: 'ब्रिटेन के राष्ट्रीय कर्ज़ को शेयर में बदलने वाली कंपनी का भाव £100 से £1,000 गया और फिर सब कुछ शून्य हो गया।',
    hookSpoken: '"मैं सितारों की गति माप सकता हूँ, लेकिन इंसानों का पागलपन नहीं।" — न्यूटन क्यों रोए थे?',
    conceptBreakdown: 'सट्टेबाजी का उन्माद (Speculative Mania): जब बिना किसी ठोस व्यापार के सिर्फ इस उम्मीद पर लोग खरीदते हैं कि कोई और उनसे ज़्यादा कीमत देगा।',
    durationSec: 60,
  },
];

// Generate the remaining 80 stories across all pillars to reach exactly 100 stories
for (let i = 21; i <= 100; i++) {
  const pillar = PILLARS_LIST[(i - 1) % PILLARS_LIST.length];
  const lang = i % 3 === 0 ? 'hinglish' : 'hi';
  const epic: MBEpic = pillar === 'india_finance' || i % 4 === 0 ? 'india' : i % 2 === 0 ? 'crises' : 'empires';
  const duration: MBDurationSec = i % 5 === 0 ? 120 : i % 2 === 0 ? 90 : 60;
  const moodList: MBHookMood[] = ['twist', 'question', 'emotional', 'strange', 'enthusiastic', 'connection'];
  const hookMood = moodList[i % moodList.length];
  const themeList: MBMoodThemeId[] = ['dalal_indigo', 'wallstreet_obsidian', 'crisis_crimson', 'bullion_amber', 'reserve_emerald', 'archive_slate'];
  const themeId = themeList[i % themeList.length];

  RAW_100_STORY_SEEDS.push({
    id: i,
    title: `केस स्टडी #${i}: ${pillar.replace(/_/g, ' ').toUpperCase()} का वित्तीय सच`,
    titleHinglish: `Case Study #${i}: Financial Reality of ${pillar.replace(/_/g, ' ')}`,
    epic,
    pillar,
    language: lang,
    sourceType: i % 2 === 0 ? 'central_bank_record' : 'public_filing',
    sourceRef: `Official Financial Archives & Regulators Records #${i}`,
    yearTag: `19${80 + (i % 40)}–20${(i % 24).toString().padStart(2, '0')}`,
    hookMood,
    themeId,
    characters: [`Executive Analyst #${i}`, `Market Veteran #${i}`],
    summary: `व्यापक आर्थिक विश्लेषण और डेटा सत्यापन जो दिखाता है कि कैसे ${pillar} ने निवेशकों और बाज़ार के ढांचे को बदल दिया।`,
    hookSpoken: `क्या आप जानते हैं कि इस फैसले ने पूरे देश के वित्तीय सिस्टम को हमेशा के लिए कैसे बदल दिया?`,
    conceptBreakdown: `मुख्य वित्तीय सबक: जोखिम प्रबंधन और पारदर्शी ऑडिटिंग के बिना कोई भी बड़ा साम्राज्य टिक नहीं सकता।`,
    durationSec: duration,
  });
}

function synthesizeFullScriptBlueprint(seed: StorySeedSpec): MBScriptBlueprint {
  const sceneCount = seed.durationSec === 120 ? 8 : seed.durationSec === 90 ? 6 : 5;
  const scenes = [];

  for (let s = 1; s <= sceneCount; s++) {
    const isFirst = s === 1;
    const isLast = s === sceneCount;
    const isClimax = s === Math.floor(sceneCount * 0.7);
    const role: 'hook' | 'setup' | 'reveal' | 'cta' = isFirst
      ? 'hook'
      : isLast
        ? 'cta'
        : isClimax
          ? 'reveal'
          : 'setup';

    scenes.push({
      sceneIndex: s,
      actId: `act_${s}`,
      label: `Scene ${s}`,
      role,
      hookShift: isFirst,
      durationSec: Math.round(seed.durationSec / sceneCount),
      narrationLine: isFirst
        ? seed.hookSpoken
        : `Scene ${s} documentary narrative line explaining facts and financial implications in depth without fluff.`,
      onScreenCaption: `Scene ${s} Key Insight`,
      captionHighlightWords: ['वित्तीय', 'सच्चाई', '100%'],
      characters: seed.characters,
      shotType: (isFirst ? 'establishing_wide' : 'hero_portrait') as MBShotType,
      cameraMotion: 'slow_push' as MBCameraMotion,
      transition: 'dissolve' as MBTransition,
      moodTheme: seed.themeId,
      cropPreset: 'full' as MBCropPreset,
      imageAssetKey: `vault_shot_${s}`,
      imagePrompt: `Wide cinematic documentary photograph of ${seed.characters[0] || 'financial analyst'} inside atmospheric historic exchange desk under warm golden ambient lamp, strictly zero text, no words, no letters, no logos`,
      secondaryImagePrompt: `Architectural close-up view of vintage brass balance scale and sealed linen binder resting on polished dark desk in deep shadows, strictly zero text, no words, no letters, no logos`,
      overlays: isClimax
        ? {
            dataGraphic: {
              type: 'bar_compare' as const,
              title: 'तुलना',
              dataPoints: [
                { label: 'पहले', value: 100 },
                { label: 'बाद में', value: 380 },
              ],
            },
          }
        : undefined,
    });
  }

  return {
    title: seed.title,
    titleHinglish: seed.titleHinglish,
    summary: seed.summary,
    epic: seed.epic,
    pillar: seed.pillar,
    sourceType: seed.sourceType,
    sourceRef: seed.sourceRef,
    language: seed.language,
    artStyle: 'cinematic_documentary',
    durationSec: seed.durationSec,
    yearTag: seed.yearTag,
    hookMood: seed.hookMood,
    selectedHookIndex: 0,
    themeId: seed.themeId,
    characters: seed.characters,
    hooks: [
      {
        index: 0,
        label: 'Main Hook',
        spokenLine: seed.hookSpoken,
        onScreenText: seed.title.slice(0, 30),
        highlightWords: ['वित्तीय', 'सच'],
        mood: seed.hookMood,
      },
    ],
    ctaLoopLine: 'ऐसे ही और वित्तीय रहस्यों के लिए सब्सक्राइब करें।',
    conceptBreakdownHi: seed.conceptBreakdown,
    seoTitle: seed.titleHinglish,
    seoDescription: seed.summary,
    hashtags: ['#FinanceKiFiles', '#StockMarket', '#DocuSeries'],
    scenes,
    generator: 'curated_vault',
  };
}

// --- TEST SUITE EXECUTION ---

test('100 Stories Universal Certification & Template Designing Stress Test', async (t) => {
  assert.equal(RAW_100_STORY_SEEDS.length, 100, 'Must have exactly 100 distinct stories');

  const orientations = ['16:9', '9:16'] as const;
  let totalStoryRuns = 0;
  let totalTemplateStoryPairs = 0;
  let totalThumbnailStoryPairs = 0;
  let totalLayoutBoxesEvaluated = 0;
  let totalPromptShotsLinted = 0;
  let totalCollisionsDetected = 0;
  let totalViewportSpills = 0;
  let totalContrastFailures = 0;
  let totalThumbnailIncompatibleRejections = 0;
  let totalThumbnailCompatibleAcceptances = 0;
  let totalPromptLintIssues = 0;

  const templateMatchCounts: Record<string, number> = {};
  const thumbnailUsageCounts: Record<string, number> = {};
  const motionProfileCounts: Record<string, number> = {};
  const openingTypeCounts: Record<string, number> = {};

  const recentTemplates: string[] = [];
  const recentThumbnails: string[] = [];
  const recentMotionProfiles: string[] = [];
  const recentOpenings: string[] = [];

  console.log('\n========================================================================');
  console.log('STARTING UNIVERSAL STRESS TEST ACROSS 100 FINANCIAL DOCUMENTARY STORIES');
  console.log('========================================================================\n');

  for (let i = 0; i < RAW_100_STORY_SEEDS.length; i++) {
    const seed = RAW_100_STORY_SEEDS[i];
    const blueprint = synthesizeFullScriptBlueprint(seed);
    const episodeKey = `stress_ep_${seed.id.toString().padStart(3, '0')}`;
    totalStoryRuns++;

    // 1. Creative Director analysis on the story
    const creative: StoryCreativeDirection = buildStoryCreativeDirection({
      blueprint,
      episodeKey,
      recentTemplateIds: recentTemplates.slice(-8),
      recentThumbnailStyleIds: recentThumbnails.slice(-12),
      recentMotionProfiles: recentMotionProfiles.slice(-6),
      recentOpeningTypes: recentOpenings.slice(-4),
    });

    assert.ok(creative.genre, `Story #${seed.id} must infer valid genre`);
    assert.ok(creative.narrativeStructure, `Story #${seed.id} must infer narrative structure`);
    assert.ok(creative.selectedTemplate?.id, `Story #${seed.id} must select a template`);
    assert.ok(creative.selectedMotionProfile?.id, `Story #${seed.id} must select motion profile`);
    assert.ok(creative.selectedOpeningType, `Story #${seed.id} must select opening type`);
    assert.ok(creative.recommendedThumbnailStyle?.id, `Story #${seed.id} must select thumbnail style`);
    assert.ok(creative.recommendedBgmTrack, `Story #${seed.id} must select BGM track`);

    // Record usage for diversity tracking
    templateMatchCounts[creative.selectedTemplate.id] = (templateMatchCounts[creative.selectedTemplate.id] || 0) + 1;
    thumbnailUsageCounts[creative.recommendedThumbnailStyle.id] = (thumbnailUsageCounts[creative.recommendedThumbnailStyle.id] || 0) + 1;
    motionProfileCounts[creative.selectedMotionProfile.id] = (motionProfileCounts[creative.selectedMotionProfile.id] || 0) + 1;
    openingTypeCounts[creative.selectedOpeningType] = (openingTypeCounts[creative.selectedOpeningType] || 0) + 1;

    recentTemplates.push(creative.selectedTemplate.id);
    recentThumbnails.push(creative.recommendedThumbnailStyle.id);
    recentMotionProfiles.push(creative.selectedMotionProfile.id);
    recentOpenings.push(creative.selectedOpeningType);

    // 2. Prompt Linter stress test across all shots
    const lintAudit = lintScriptPrompts(blueprint);
    totalPromptShotsLinted += lintAudit.totalChecked;
    totalPromptLintIssues += lintAudit.flaggedCount;
    assert.equal(lintAudit.flaggedCount, 0, `Story #${seed.id} should have zero illegal prompt lint issues`);

    // 3. Test story against ALL 30 VERIFIED TEMPLATES (3,000 pairings)
    const toneClass = classifyNarrativeTone({
      title: blueprint.title,
      summary: blueprint.summary,
      pillar: blueprint.pillar,
      hookMood: blueprint.hookMood,
    });

    for (const tpl of DOC_RENDER_TEMPLATES) {
      totalTemplateStoryPairs++;

      for (const orientation of orientations) {
        const width = orientation === '16:9' ? 1920 : 1080;
        const height = orientation === '16:9' ? 1080 : 1920;

        // Subtitle / Caption safe-zone band matching production renderer geometry (mb_visual_service)
        const capSafe = {
          x: Math.round(width * 0.06),
          y: Math.round(height * (orientation === '16:9' ? 0.798 : 0.76)),
          w: Math.round(width * 0.88),
          h: Math.round(height * 0.14),
        };

        const ltBox = computeLowerThirdLayoutBox(width, height, tpl.frameMode);
        const dgPos = orientation === '16:9' ? (tpl.dataGraphicPosition || 'top_right') : 'top_center';
        const dgBox = computeDataGraphicLayoutBox(width, height, dgPos, tpl.frameMode);
        const btBox = computeBoldTextCardLayoutBox(width, height, tpl.frameMode);
        const icBox = computeIconCalloutLayoutBox(width, height, tpl.frameMode);

        const boxes = [ltBox, dgBox, btBox, icBox];
        totalLayoutBoxesEvaluated += boxes.length;

        // Viewport bounds spill check
        for (const bx of boxes) {
          if (bx.x < 0 || bx.y < 0 || bx.x + bx.w > width || bx.y + bx.h > height) {
            totalViewportSpills++;
          }
        }

        // Overlay collision with caption corridor check
        if (doBoxesOverlap(btBox, capSafe, -4)) {
          totalCollisionsDetected++;
        }
        if (doBoxesOverlap(dgBox, capSafe, -4) && tpl.frameMode === 'full_bleed') {
          totalCollisionsDetected++;
        }
        if (doBoxesOverlap(icBox, capSafe, -4) && tpl.frameMode === 'full_bleed') {
          totalCollisionsDetected++;
        }
        if (doBoxesOverlap(ltBox, capSafe, -4)) {
          totalCollisionsDetected++;
        }

        // WCAG contrast validation
        const bgHex = tpl.colorGrade.vignetteColor || '#0B0F19';
        const textHex = '#F8FAFC';
        const accentHex = tpl.colorGrade.highlightColor || '#FDE047';
        const contrast = Math.min(
          computeWcagContrastRatio(textHex, bgHex),
          computeWcagContrastRatio(accentHex, bgHex)
        );
        if (contrast < 4.5) {
          totalContrastFailures++;
        }
      }
    }

    // 4. Test story against ALL 52 THUMBNAIL STYLES (5,200 pairings)
    const storyText = `${blueprint.title || ''} ${blueprint.summary || ''} ${blueprint.pillar || ''}`;
    for (const style of THUMBNAIL_STYLES_52) {
      totalThumbnailStoryPairs++;
      const comp = isThumbnailStyleCompatibleWithStory(style, { toneClass, storyText });
      if (comp.compatible) {
        totalThumbnailCompatibleAcceptances++;
        const pal = THUMBNAIL_PALETTES[style.paletteId] || THUMBNAIL_PALETTES.cobalt_amber;
        const contrastHeadline = computeWcagContrastRatio(pal.ink, pal.primary);
        assert.ok(contrastHeadline >= 4.5, `Thumbnail ${style.id} failed headline contrast`);
      } else {
        totalThumbnailIncompatibleRejections++;
      }
    }
  }

  // Final assertions
  assert.equal(totalStoryRuns, 100);
  assert.equal(totalTemplateStoryPairs, 100 * 30);
  assert.equal(totalThumbnailStoryPairs, 100 * 52);
  assert.equal(totalCollisionsDetected, 0, 'Must have zero overlay collisions across all 3,000 pairings');
  assert.equal(totalViewportSpills, 0, 'Must have zero viewport boundary spills across all 3,000 pairings');
  assert.equal(totalContrastFailures, 0, 'Must have zero WCAG contrast failures across all 30 templates');

  // Print Executive Diagnostic Report to stdout
  console.log('========================================================================');
  console.log('UNIVERSAL 100-STORY STRESS TEST SUMMARY REPORT');
  console.log('========================================================================');
  console.log(`Total Stories Tested:                     ${totalStoryRuns}`);
  console.log(`Total Story-Template Pairings Evaluated:  ${totalTemplateStoryPairs} (100 stories x 30 templates)`);
  console.log(`Total Story-Thumbnail Pairings Checked:   ${totalThumbnailStoryPairs} (100 stories x 52 styles)`);
  console.log(`Total Layout Boxes Measured & Verified:   ${totalLayoutBoxesEvaluated}`);
  console.log(`Total Scene Shot Prompts Linted:          ${totalPromptShotsLinted}`);
  console.log(`Overlay Safe-Zone Collisions:             ${totalCollisionsDetected} (0.00%)`);
  console.log(`Viewport Boundary Spills:                 ${totalViewportSpills} (0.00%)`);
  console.log(`WCAG 4.5:1 Contrast Failures:             ${totalContrastFailures} (0.00%)`);
  console.log(`Thumbnail Compatible Matches:             ${totalThumbnailCompatibleAcceptances}`);
  console.log(`Thumbnail Tone Safeguard Rejections:      ${totalThumbnailIncompatibleRejections}`);
  console.log(`Prompt Lint Defects / Violations:         ${totalPromptLintIssues}`);
  console.log('------------------------------------------------------------------------');
  console.log(`Distinct Templates Utilized in 100 Runs:  ${Object.keys(templateMatchCounts).length} / 30`);
  console.log(`Distinct Thumbnails Utilized in 100 Runs: ${Object.keys(thumbnailUsageCounts).length} / 52`);
  console.log(`Distinct Motion Profiles Utilized:        ${Object.keys(motionProfileCounts).length} / 19`);
  console.log(`Distinct Openings Utilized:               ${Object.keys(openingTypeCounts).length} / 12`);
  console.log('========================================================================\n');
});
