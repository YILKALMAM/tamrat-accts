import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, LoaderCircle, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { CustomerNeedsAnswers, NeedsLanguage } from '../../server/services/customerNeeds';

interface NeedsPackageLine {
  productId: string;
  name: string;
  quantity: number;
  cpuCores: number;
  ramGb: number;
  storageTb: number;
  connectivityMbps: number;
  isSamplePrice: boolean;
}

interface NeedsOption {
  id: 'starter' | 'recommended' | 'growth';
  label: string;
  required: { cpu: number; ram: number; storage: number; connectivity: number };
  packages: NeedsPackageLine[];
  monthlyTotalEtb: number;
  vatRatePct: number;
  available: boolean;
  affordable: boolean;
  isSamplePrice: boolean;
}

interface NeedsProfileResponse {
  status: 'not_started' | 'skipped' | 'completed' | 'deleted';
  consentAt: string | null;
  answers: CustomerNeedsAnswers | null;
}

interface NeedsRecommendationsResponse {
  enoughInformation: boolean;
  handoverRequired: boolean;
  handoverMessage: string | null;
  budgetInsufficient: boolean;
  sizingRulesSample: boolean;
  options: NeedsOption[];
  realUsageGuidance: { action: 'upgrade' | 'downgrade'; message: string } | null;
  explanation?: string;
  providerMode?: string;
}

interface CustomerNeedsSurveyProps {
  customerId?: string | null;
  isInternalPreview?: boolean;
  preferredLanguage?: string | null;
  onSelectOption?: (items: Array<{ productId: string; quantity: number }>, label: string) => void;
  onRequestHuman?: () => void;
}

const EMPTY_ANSWERS: CustomerNeedsAnswers = {
  organizationType: 'unknown',
  organizationOther: '',
  mainPurpose: 'unknown',
  purposeOther: '',
  usersCount: null,
  concurrentUsers: null,
  storedDataValue: null,
  storedDataUnit: 'GB',
  annualGrowthValue: null,
  annualGrowthUnit: 'GB',
  peakTimes: 'unknown',
  downtimeCriticality: 'unknown',
  currentInternetMbps: null,
  internetProblems: 'unknown',
  internetOther: '',
  monthlyBudget: 'prefer_not_to_say',
};

const TEXT = {
  en: {
    title: 'Help us understand your service needs',
    why: 'These questions help us estimate CPU, RAM, storage, and connectivity that fit your organization. Your answers are optional, private to your organization, and can be edited or deleted later.',
    start: 'Start the 2-minute survey',
    edit: 'Edit answers',
    skipped: 'You skipped the survey. You can answer it now or later.',
    deleted: 'Your answers were deleted. You can complete a new survey at any time.',
    consent: 'I agree to save these answers to recommend suitable service packages. I can change or delete them later.',
    save: 'Save and see suggestions',
    skip: 'Skip for now',
    delete: 'Delete my answers',
    consentRequired: 'Please agree before saving your answers.',
    organization: 'What kind of organization are you?',
    purpose: 'What do you mainly want to do?',
    users: 'How many people will use it?',
    concurrent: 'How many may use it at the same time?',
    dataNow: 'How much data do you store now?',
    growth: 'How much will that data grow in one year?',
    peak: 'When are your busiest times?',
    downtime: 'How serious would downtime be?',
    internet: 'What is your current internet speed in Mbps?',
    problems: 'Do you have internet problems?',
    budget: 'Monthly budget in ETB (optional)',
    dontKnow: "I don't know",
    units: 'Unit',
    other: 'Please describe',
    generating: 'Checking packages and capacity...',
    suggestions: 'Suggested options',
    chooseOption: 'Review this option',
    sample: 'This is a notice, not an error. Package sizes use initial estimates; a Super Administrator must review and confirm them before they are treated as approved.',
    available: 'Capacity available',
    unavailable: 'Not available now',
    affordable: 'Within your budget',
    overBudget: 'Above your budget',
    vat: 'Monthly total, including 15% VAT',
    askPerson: 'Connect me with a person',
    insufficient: 'There is not enough information to estimate safely. Add the missing answers or connect with a person.',
    lowBudget: 'The lowest suitable option is above your budget range. We will not push a more expensive option.',
    noCapacity: 'The required capacity is not available now. We cannot promise a delivery date.',
    usageUpgrade: 'Live usage suggests that you may need more capacity. Review the recommendation with your account team.',
    usageDowngrade: 'Live usage suggests that a smaller package may meet your needs and lower costs.',
    deletedConfirm: 'Delete your saved survey answers? This cannot be undone.',
    deleteDone: 'Your saved answers were deleted.',
    saved: 'Your answers are saved.',
    loading: 'Loading your needs profile...',
    include: 'Includes',
    basedOn: 'Sized from',
    stored: 'stored',
    annualGrowth: 'annual growth',
    concurrentUsers: 'simultaneous users',
    cpu: 'vCPU',
    ram: 'GB RAM',
    storage: 'TB storage',
    connection: 'Mbps connectivity',
    orgTypes: ['Bank', 'Microfinance', 'College', 'Health', 'Trade', 'Software', 'Other', "I don't know"],
    purposes: ['Website', 'Business system', 'Database', 'File backup', 'Video', 'Development and testing', 'AI workloads', 'Other', "I don't know"],
    peakTimes: ['Business hours', 'Evenings', 'Weekends', 'All day', 'It varies', "I don't know"],
    criticality: ['Low', 'Medium', 'High', "I don't know"],
    internetProblems: ['No problems', 'Too slow', 'Unstable', 'Outages', 'Other', "I don't know"],
    budgets: ['Prefer not to say', 'Under ETB 5,000', 'ETB 5,000–15,000', 'ETB 15,000–50,000', 'Over ETB 50,000', "I don't know"],
  },
  am: {
    title: 'የአገልግሎት ፍላጎትዎን እንድንረዳ ይርዱን',
    why: 'እነዚህ ጥያቄዎች ለድርጅትዎ ተስማሚ የCPU፣ RAM፣ ማከማቻ እና ግንኙነት አቅም ለመገመት ይረዳሉ። መልሶችዎ ለድርጅትዎ ብቻ የሚታዩ ናቸው፤ በኋላ ማስተካከል ወይም መሰረዝ ይችላሉ።',
    start: 'የ2 ደቂቃ ጥናቱን ጀምር',
    edit: 'መልሶችን አስተካክል',
    skipped: 'ጥናቱን ዘለሉ። አሁን ወይም በኋላ መመለስ ይችላሉ።',
    deleted: 'መልሶችዎ ተሰርዘዋል። በማንኛውም ጊዜ አዲስ ጥናት ማጠናቀቅ ይችላሉ።',
    consent: 'ተስማሚ ፓኬጆችን ለመምከር መልሶቼ እንዲቀመጡ እስማማለሁ። በኋላ መቀየር ወይም መሰረዝ እችላለሁ።',
    save: 'አስቀምጥና ምክር አሳይ',
    skip: 'ለአሁን ዝለል',
    delete: 'መልሶቼን ሰርዝ',
    consentRequired: 'ከማስቀመጥዎ በፊት እባክዎ ይስማሙ።',
    organization: 'ድርጅትዎ ምን አይነት ነው?',
    purpose: 'በዋናነት ምን ለማድረግ ይፈልጋሉ?',
    users: 'ስንት ሰዎች ይጠቀሙበታል?',
    concurrent: 'በአንድ ጊዜ ስንት ሰዎች ሊጠቀሙ ይችላሉ?',
    dataNow: 'አሁን ምን ያህል ውሂብ ያከማቻሉ?',
    growth: 'ይህ ውሂብ በአንድ ዓመት ምን ያህል ያድጋል?',
    peak: 'በጣም የሚጠቀሙት መቼ ነው?',
    downtime: 'አገልግሎቱ መቋረጡ ምን ያህል አስቸጋሪ ነው?',
    internet: 'አሁን ያለዎት የኢንተርኔት ፍጥነት ስንት Mbps ነው?',
    problems: 'የኢንተርኔት ችግር አለ?',
    budget: 'ወርሃዊ በጀት በብር (አማራጭ)',
    dontKnow: 'አላውቅም',
    units: 'መለኪያ',
    other: 'እባክዎ ይግለጹ',
    generating: 'ፓኬጆችንና አቅምን በመፈተሽ ላይ...',
    suggestions: 'የተጠቆሙ አማራጮች',
    chooseOption: 'ይህን አማራጭ ይመልከቱ',
    sample: 'ይህ ማሳሰቢያ ነው፤ ስህተት አይደለም። የፓኬጅ መጠኖች የመጀመሪያ ግምቶች ናቸው፤ እንደተፈቀዱ ከመቆጠራቸው በፊት ከፍተኛ አስተዳዳሪ መገምገምና ማረጋገጥ አለበት።',
    available: 'አቅም አለ',
    unavailable: 'አሁን አይገኝም',
    affordable: 'በበጀትዎ ውስጥ',
    overBudget: 'ከበጀትዎ በላይ',
    vat: 'ወርሃዊ ድምር፣ 15% ቫትን ጨምሮ',
    askPerson: 'ከሰው ባለሙያ ጋር ተገናኝ',
    insufficient: 'በደህና ለመገመት መረጃው በቂ አይደለም። የጎደሉትን መልሶች ያክሉ ወይም ከባለሙያ ጋር ይገናኙ።',
    lowBudget: 'በጣም ዝቅተኛው ተስማሚ አማራጭ ከበጀትዎ በላይ ነው። የበለጠ ውድ አማራጭ አንገፋፋም።',
    noCapacity: 'የሚፈለገው አቅም አሁን የለም። የማቅረቢያ ቀን ቃል አንገባም።',
    usageUpgrade: 'ቀጥታ አጠቃቀም ተጨማሪ አቅም እንደሚያስፈልግ ያሳያል። ከአካውንት ቡድንዎ ጋር ይገምግሙ።',
    usageDowngrade: 'ቀጥታ አጠቃቀም ትንሽ ፓኬጅ ፍላጎትዎን ሊያሟላና ወጪን ሊቀንስ እንደሚችል ያሳያል።',
    deletedConfirm: 'የተቀመጡ መልሶችን ይሰርዙ? ይህን መመለስ አይቻልም።',
    deleteDone: 'የተቀመጡ መልሶች ተሰርዘዋል።',
    saved: 'መልሶችዎ ተቀምጠዋል።',
    loading: 'የፍላጎት መረጃዎን በመጫን ላይ...',
    include: 'ያካትታል',
    basedOn: 'የተገመተው በ',
    stored: 'የተከማቸ',
    annualGrowth: 'ዓመታዊ እድገት',
    concurrentUsers: 'በአንድ ጊዜ ተጠቃሚዎች',
    cpu: 'vCPU',
    ram: 'GB RAM',
    storage: 'TB ማከማቻ',
    connection: 'Mbps ግንኙነት',
    orgTypes: ['ባንክ', 'ማይክሮ ፋይናንስ', 'ኮሌጅ', 'ጤና', 'ንግድ', 'ሶፍትዌር', 'ሌላ', 'አላውቅም'],
    purposes: ['ድረ-ገጽ', 'የንግድ ስርዓት', 'ዳታቤዝ', 'የፋይል ምትኬ', 'ቪዲዮ', 'ልማትና ሙከራ', 'AI ስራዎች', 'ሌላ', 'አላውቅም'],
    peakTimes: ['የስራ ሰዓት', 'ምሽት', 'ቅዳሜና እሁድ', 'ቀኑን ሙሉ', 'ይለያያል', 'አላውቅም'],
    criticality: ['ዝቅተኛ', 'መካከለኛ', 'ከፍተኛ', 'አላውቅም'],
    internetProblems: ['ችግር የለም', 'ዝግ ነው', 'ያልተረጋጋ', 'መቋረጥ', 'ሌላ', 'አላውቅም'],
    budgets: ['መግለጽ አልፈልግም', 'ከETB 5,000 በታች', 'ETB 5,000–15,000', 'ETB 15,000–50,000', 'ከETB 50,000 በላይ', 'አላውቅም'],
  },
  om: {
    title: 'Fedhii tajaajilaa keessan akka hubannu nu gargaaraa',
    why: 'Gaaffileen kun CPU, RAM, kuusaa fi interneetii dhaabbata keessaniif malu tilmaamuuf nu gargaaru. Deebiin keessan dhaabbata keessaniif qofa mul’ata; yeroo biraa jijjiiruu ykn haquu dandeessu.',
    start: 'Gaaffii daqiiqaa 2 jalqabi',
    edit: 'Deebii jijjiiri',
    skipped: 'Gaaffii kana darbite. Amma ykn yeroo biraa deebisuu dandeessu.',
    deleted: 'Deebiin keessan haqameera. Yeroo barbaaddan gaaffii haaraa guutuu dandeessu.',
    consent: 'Paakeejii mijataa akka gorsuuf deebiin koo akka kuufamu nan eeyyama. Booda jijjiiruu ykn haquu nan danda’a.',
    save: 'Kuusiitii gorsa argadhu',
    skip: 'Ammaaf darbi',
    delete: 'Deebii koo haqi',
    consentRequired: 'Deebii kuusuu dura maaloo eeyyama kenni.',
    organization: 'Dhaabbanni keessan maal fakkaata?',
    purpose: 'Baay’inaan maal hojjechuuf barbaaddu?',
    users: 'Namoonni meeqa itti fayyadamu?',
    concurrent: 'Yeroo tokkotti namoonni meeqa fayyadamuu danda’u?',
    dataNow: 'Amma odeeffannoo hammam kuuftu?',
    growth: 'Odeeffannoon kun waggaa tokko keessatti hammam dabala?',
    peak: 'Yeroo hojii baay’een keessan yoom?',
    downtime: 'Tajaajilli yoo cite hammam rakkoo ta’a?',
    internet: 'Saffisni interneetii keessan amma Mbps meeqa?',
    problems: 'Rakkoon interneetii jiraa?',
    budget: 'Baajata ji’aa ETB keessatti (filannoo)',
    dontKnow: 'Hin beeku',
    units: 'Safartuu',
    other: 'Maaloo ibsi',
    generating: 'Paakeejii fi dandeettii ilaalaa jira...',
    suggestions: 'Filannoo gorfaman',
    chooseOption: 'Filannoo kana irra deebi’aa ilaalaa',
    sample: 'Kun beeksisa; dogoggora miti. Hammamtaan paakeejii tilmaama jalqabaa irratti hundaa’a. Osoo akka seeraatti hin fudhatamin dura Super Administrator’n ilaaluu fi mirkaneessuu qaba.',
    available: 'Dandeettiin jira',
    unavailable: 'Amma hin jiru',
    affordable: 'Baajata keessan keessa',
    overBudget: 'Baajata keessan ol',
    vat: 'Waliigala ji’aa, VAT 15% dabalatee',
    askPerson: 'Nama ogeessaa wajjin wal qunnami',
    insufficient: 'Tilmaama nageenya qabuuf odeeffannoon gahaa miti. Deebii hafan guutaa ykn nama ogeessaa gaafadhaa.',
    lowBudget: 'Filannoon mijataan gatii xiqqaan baajata keessan caala. Filannoo qaalii hin dhiibnu.',
    noCapacity: 'Dandeettiin barbaadamu amma hin jiru. Guyyaa dhiyeessii mirkaneessuu hin dandeenyu.',
    usageUpgrade: 'Itti fayyadamni kallattii dandeettii dabalataa akka barbaachisu agarsiisa. Garee herrega keessanii wajjin ilaalaa.',
    usageDowngrade: 'Itti fayyadamni kallattii paakeejiin xiqqaan fedhii keessan guutuu fi baasii hir’isuu akka danda’u agarsiisa.',
    deletedConfirm: 'Deebii kuufame haquu? Kun deebisanii hin argamu.',
    deleteDone: 'Deebiin kuufame haqameera.',
    saved: 'Deebiin keessan kuufameera.',
    loading: 'Odeeffannoo fedhii keessanii fe’aa jira...',
    include: 'Kan of keessaa qabu',
    basedOn: 'Kan irratti hundaa’e',
    stored: 'kuufame',
    annualGrowth: 'guddina waggaa',
    concurrentUsers: 'fayyadamtoota yeroo tokkotti',
    cpu: 'vCPU',
    ram: 'GB RAM',
    storage: 'TB kuusaa',
    connection: 'Mbps interneetii',
    orgTypes: ['Baankii', 'Maayikiroo faayinaansii', 'Kolleejjii', 'Fayyaa', 'Daldala', 'Softiweeri', 'Kan biraa', 'Hin beeku'],
    purposes: ['Marsariitii', 'Sirna daldalaa', 'Kuusdeetaa', 'Kuusaa faayilii', 'Viidiyoo', 'Misooma fi qorannoo', 'Hojii AI', 'Kan biraa', 'Hin beeku'],
    peakTimes: ['Yeroo hojii', 'Galgala', 'Dhuma torbee', 'Guyyaa guutuu', 'Ni jijjiirama', 'Hin beeku'],
    criticality: ['Xiqqaa', 'Giddugaleessa', 'Guddaa', 'Hin beeku'],
    internetProblems: ['Rakkoo hin qabu', 'Suuta', 'Hin tasgabboofne', 'Cituu', 'Kan biraa', 'Hin beeku'],
    budgets: ['Ibsuu hin barbaadu', 'ETB 5,000 gadi', 'ETB 5,000–15,000', 'ETB 15,000–50,000', 'ETB 50,000 ol', 'Hin beeku'],
  },
} as const;

function formatEtb(value: number, language: NeedsLanguage) {
  return `ETB ${Number(value || 0).toLocaleString(language === 'en' ? 'en-US' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const CustomerNeedsSurvey: React.FC<CustomerNeedsSurveyProps> = ({
  customerId,
  isInternalPreview = false,
  preferredLanguage,
  onSelectOption,
  onRequestHuman,
}) => {
  const [language, setLanguage] = useState<NeedsLanguage>(
    preferredLanguage === 'am' || preferredLanguage === 'om' ? preferredLanguage : 'en'
  );
  const [profile, setProfile] = useState<NeedsProfileResponse | null>(null);
  const [answers, setAnswers] = useState<CustomerNeedsAnswers>(EMPTY_ANSWERS);
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<NeedsRecommendationsResponse | null>(null);
  const t = TEXT[language];
  const targetQuery = customerId ? `?customerId=${encodeURIComponent(customerId)}` : '';

  const loadProfile = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch<{ profile: NeedsProfileResponse }>(`/portal/needs${targetQuery}`);
      setProfile(response.profile);
      if (response.profile.answers) setAnswers(response.profile.answers);
      if (response.profile.status === 'not_started') setOpen(true);
    } catch (err: any) {
      setError(err?.message || 'Unable to load your needs profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLanguage(preferredLanguage === 'am' || preferredLanguage === 'om' ? preferredLanguage : 'en');
  }, [preferredLanguage]);

  useEffect(() => {
    void loadProfile();
  }, [customerId]);

  const updateAnswer = <K extends keyof CustomerNeedsAnswers>(field: K, value: CustomerNeedsAnswers[K]) => {
    setAnswers((current) => ({ ...current, [field]: value }));
  };

  const getRecommendations = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch<NeedsRecommendationsResponse>('/portal/needs/recommendations', {
        method: 'POST',
        body: JSON.stringify({ language }),
      });
      setRecommendations(response);
    } catch (err: any) {
      setError(err?.message || 'Unable to calculate package recommendations.');
    } finally {
      setBusy(false);
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!consent) {
      setError(t.consentRequired);
      return;
    }
    setBusy(true);
    try {
      const response = await apiFetch<{ profile: NeedsProfileResponse }>('/portal/needs', {
        method: 'PUT',
        body: JSON.stringify({ consent: true, answers }),
      });
      setProfile(response.profile);
      setOpen(false);
      setNotice(t.saved);
      await getRecommendations();
    } catch (err: any) {
      setError(err?.message || 'Unable to save your survey answers.');
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch<{ profile: NeedsProfileResponse }>('/portal/needs/skip', { method: 'POST' });
      setProfile(response.profile);
      setOpen(false);
      setRecommendations(null);
    } catch (err: any) {
      setError(err?.message || 'Unable to skip the survey.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(t.deletedConfirm)) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch<{ profile: NeedsProfileResponse }>('/portal/needs', { method: 'DELETE' });
      setProfile(response.profile);
      setAnswers(EMPTY_ANSWERS);
      setRecommendations(null);
      setOpen(false);
      setNotice(t.deleteDone);
    } catch (err: any) {
      setError(err?.message || 'Unable to delete your survey answers.');
    } finally {
      setBusy(false);
    }
  };

  const selectField = (
    field: keyof CustomerNeedsAnswers,
    label: string,
    values: readonly string[],
    labels: readonly string[],
    includeUnknown = false
  ) => (
    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
      {label}
      <select
        value={String(answers[field])}
        onChange={(event) => updateAnswer(field, event.target.value as never)}
        className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-white px-3 py-2 text-sm text-slate-900 dark:border-[#363169] dark:bg-[#14122B] dark:text-white"
      >
        {values.map((value, index) => (
          <option value={value} key={value}>{labels[index]}</option>
        ))}
        {includeUnknown && <option value="unknown">{t.dontKnow}</option>}
      </select>
    </label>
  );

  const numberField = (
    field: 'usersCount' | 'concurrentUsers' | 'storedDataValue' | 'annualGrowthValue' | 'currentInternetMbps',
    label: string,
    max: number,
    unitField?: 'storedDataUnit' | 'annualGrowthUnit'
  ) => (
    <div className="space-y-1">
      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor={`needs-${field}`}>{label}</label>
      <div className="flex items-center gap-2">
        <input
          id={`needs-${field}`}
          type="number"
          min="0"
          max={max}
          step={field.includes('DataValue') ? '0.1' : '1'}
          value={answers[field] ?? ''}
          disabled={answers[field] === null}
          onChange={(event) => updateAnswer(field, event.target.value === '' ? null : Number(event.target.value))}
          placeholder={t.dontKnow}
          className="min-w-0 flex-1 rounded-lg border border-[#E6E4F0] bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50 dark:border-[#363169] dark:bg-[#14122B] dark:text-white"
        />
        {unitField && (
          <select
            value={answers[unitField]}
            onChange={(event) => updateAnswer(unitField, event.target.value as 'GB' | 'TB')}
            aria-label={t.units}
            className="rounded-lg border border-[#E6E4F0] bg-white px-2 py-2 text-sm dark:border-[#363169] dark:bg-[#14122B]"
          >
            <option value="GB">GB</option>
            <option value="TB">TB</option>
          </select>
        )}
      </div>
      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <input
          type="checkbox"
          checked={answers[field] === null}
          onChange={(event) => updateAnswer(field, event.target.checked ? null : 0)}
        />
        {t.dontKnow}
      </label>
    </div>
  );

  if (loading) {
    return <div className="rounded-xl border border-[#E6E4F0] bg-white p-4 text-xs text-slate-500 dark:border-[#2C2854] dark:bg-[#1B1836]">{t.loading}</div>;
  }

  const isComplete = profile?.status === 'completed';
  const showInvitation = profile?.status === 'not_started' || profile?.status === 'skipped' || profile?.status === 'deleted';

  return (
    <section className="space-y-4 rounded-xl border border-[#E6E4F0] bg-white p-4 dark:border-[#2C2854] dark:bg-[#1B1836] sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t.title}</h3>
          <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t.why}</p>
        </div>
        <select
          value={language}
          onChange={(event) => setLanguage(event.target.value as NeedsLanguage)}
          aria-label="Survey language"
          className="rounded-lg border border-[#E6E4F0] bg-white px-2 py-1.5 text-xs dark:border-[#363169] dark:bg-[#14122B]"
        >
          <option value="en">English</option>
          <option value="am">አማርኛ</option>
          <option value="om">Afaan Oromo</option>
        </select>
      </header>

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</div>}

      {showInvitation && !open && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 dark:bg-[#14122B]">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {profile?.status === 'skipped' ? t.skipped : profile?.status === 'deleted' ? t.deleted : t.why}
          </p>
          {!isInternalPreview && (
            <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-[#6355F6] px-3 py-2 text-xs font-medium text-white">
              {t.start}
            </button>
          )}
        </div>
      )}

      {open && !isInternalPreview && (
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            {selectField('organizationType', t.organization, ORGANIZATION_VALUES, t.orgTypes)}
            {answers.organizationType === 'other' && (
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.other}
                <input value={answers.organizationOther} maxLength={120} onChange={(e) => updateAnswer('organizationOther', e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-white px-3 py-2 dark:border-[#363169] dark:bg-[#14122B]" />
              </label>
            )}
            {selectField('mainPurpose', t.purpose, PURPOSE_VALUES, t.purposes)}
            {answers.mainPurpose === 'other' && (
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.other}
                <input value={answers.purposeOther} maxLength={120} onChange={(e) => updateAnswer('purposeOther', e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-white px-3 py-2 dark:border-[#363169] dark:bg-[#14122B]" />
              </label>
            )}
            {numberField('usersCount', t.users, 10_000_000)}
            {numberField('concurrentUsers', t.concurrent, 10_000_000)}
            {numberField('storedDataValue', t.dataNow, 10_000_000, 'storedDataUnit')}
            {numberField('annualGrowthValue', t.growth, 10_000_000, 'annualGrowthUnit')}
            {selectField('peakTimes', t.peak, PEAK_VALUES, t.peakTimes)}
            {selectField('downtimeCriticality', t.downtime, CRITICALITY_VALUES, t.criticality)}
            {numberField('currentInternetMbps', t.internet, 1_000_000)}
            {selectField('internetProblems', t.problems, INTERNET_VALUES, t.internetProblems)}
            {answers.internetProblems === 'other' && (
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.other}
                <input value={answers.internetOther} maxLength={120} onChange={(e) => updateAnswer('internetOther', e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-white px-3 py-2 dark:border-[#363169] dark:bg-[#14122B]" />
              </label>
            )}
            {selectField('monthlyBudget', t.budget, BUDGET_VALUES, t.budgets)}
          </div>
          <label className="flex items-start gap-2 rounded-lg bg-[#F5F4FF] p-3 text-xs text-slate-700 dark:bg-[#242046] dark:text-slate-200">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5" />
            <span>{t.consent}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-[#6355F6] px-4 py-2 text-xs font-medium text-white disabled:opacity-50">
              {busy && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
              {t.save}
            </button>
            <button type="button" disabled={busy} onClick={skip} className="rounded-lg border border-[#E6E4F0] px-4 py-2 text-xs text-slate-700 dark:border-[#363169] dark:text-slate-200">{t.skip}</button>
            {isComplete && <button type="button" disabled={busy} onClick={remove} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:text-red-300"><Trash2 className="h-3.5 w-3.5" />{t.delete}</button>}
          </div>
        </form>
      )}

      {isComplete && !open && !isInternalPreview && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setConsent(true); setOpen(true); }} className="rounded-lg border border-[#E6E4F0] px-3 py-2 text-xs font-medium text-slate-700 dark:border-[#363169] dark:text-slate-200">{t.edit}</button>
          <button type="button" disabled={busy} onClick={getRecommendations} className="rounded-lg bg-[#6355F6] px-3 py-2 text-xs font-medium text-white disabled:opacity-50">{busy ? t.generating : t.suggestions}</button>
          <button type="button" disabled={busy} onClick={remove} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:text-red-300"><Trash2 className="h-3.5 w-3.5" />{t.delete}</button>
        </div>
      )}

      {isInternalPreview && isComplete && (
        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-[#14122B] dark:text-slate-300">
          {profile?.answers?.organizationType} · {profile?.answers?.mainPurpose} · {profile?.answers?.concurrentUsers ?? t.dontKnow} {t.concurrentUsers}
        </div>
      )}

      {recommendations && (
        <div className="space-y-3">
          {recommendations.sizingRulesSample && (
            <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.sample}</span>
            </div>
          )}
          {recommendations.explanation && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 dark:bg-[#14122B] dark:text-slate-200">{recommendations.explanation}</p>}
          {!recommendations.enoughInformation && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.insufficient}</span>
            </div>
          )}
          {recommendations.budgetInsufficient && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{t.lowBudget}</p>}
          {recommendations.handoverRequired && recommendations.enoughInformation && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{t.noCapacity}</p>}
          {recommendations.realUsageGuidance && (
            <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
              {recommendations.realUsageGuidance.action === 'upgrade' ? t.usageUpgrade : t.usageDowngrade}
            </p>
          )}
          {recommendations.options.length > 0 && (
            <div className="grid gap-3 lg:grid-cols-3">
              {recommendations.options.map((option) => (
                <article key={option.id} className={`rounded-xl border p-4 ${option.id === 'recommended' ? 'border-[#6355F6] bg-[#F8F7FF] dark:bg-[#242046]/50' : 'border-[#E6E4F0] dark:border-[#363169]'}`}>
                  {profile?.answers && (
                    <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {t.basedOn} {profile.answers.concurrentUsers ?? t.dontKnow} {t.concurrentUsers}, {t.purposes[PURPOSE_VALUES.indexOf(profile.answers.mainPurpose)]}, {profile.answers.storedDataValue ?? t.dontKnow} {profile.answers.storedDataUnit} {t.stored}, {profile.answers.annualGrowthValue ?? t.dontKnow} {profile.answers.annualGrowthUnit} {t.annualGrowth}.
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{option.label}</h4>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-medium ${option.available ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'}`}>
                      {option.available ? t.available : t.unavailable}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    {t.include}: {option.required.cpu} {t.cpu}, {option.required.ram} {t.ram}, {option.required.storage.toFixed(2)} {t.storage}, {option.required.connectivity} {t.connection}.
                  </p>
                  <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {option.packages.map((line) => <li key={line.productId}>{line.name} × {line.quantity}</li>)}
                  </ul>
                  <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">{t.vat}</p>
                  <p className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white">{formatEtb(option.monthlyTotalEtb, language)}</p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {option.affordable ? t.affordable : t.overBudget}
                    {option.isSamplePrice ? ' · Sample price' : ''}
                  </p>
                  {onSelectOption && !isInternalPreview && (
                    <button
                      type="button"
                      disabled={!option.available || !option.affordable}
                      onClick={() => onSelectOption(
                        option.packages.map((line) => ({ productId: line.productId, quantity: line.quantity })),
                        option.label
                      )}
                      className="mt-3 w-full rounded-lg bg-[#6355F6] px-3 py-2 text-xs font-medium text-white hover:bg-[#5143E0] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t.chooseOption}
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
          {(recommendations.handoverRequired || !recommendations.enoughInformation) && onRequestHuman && !isInternalPreview && (
            <button type="button" onClick={onRequestHuman} className="inline-flex items-center gap-2 rounded-lg border border-[#E6E4F0] px-3 py-2 text-xs font-medium text-slate-700 dark:border-[#363169] dark:text-slate-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t.askPerson}
            </button>
          )}
        </div>
      )}
    </section>
  );
};

const ORGANIZATION_VALUES = ['bank', 'microfinance', 'college', 'health', 'trade', 'software', 'other', 'unknown'] as const;
const PURPOSE_VALUES = ['website', 'business_system', 'database', 'file_backup', 'video', 'development_testing', 'ai_workloads', 'other', 'unknown'] as const;
const PEAK_VALUES = ['business_hours', 'evenings', 'weekends', 'all_day', 'varies', 'unknown'] as const;
const CRITICALITY_VALUES = ['low', 'medium', 'high', 'unknown'] as const;
const INTERNET_VALUES = ['none', 'slow', 'unstable', 'outages', 'other', 'unknown'] as const;
const BUDGET_VALUES = ['prefer_not_to_say', 'under_5000', '5000_15000', '15000_50000', 'over_50000', 'unknown'] as const;
