import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Button, Logo, Progress, Select, Toggle } from '@/components/ui';
import { backendFetch } from '@/lib/backendApi';
import { RX, upper } from '@/lib/format';
import { GEM_SERVICE_GROUPS } from '@/lib/gemServices';
import { useSession } from '@/lib/session';
import type { Business, PastOrder } from '@/lib/supabase';
import { colors, font, radius, shadow, space } from '@/lib/theme';

const TOTAL_INPUT_STEPS = 8;

type OfferingType = 'Products' | 'Services' | 'Both';
type MsmeType = 'Micro' | 'Small' | 'Medium';

const COMPANY_TYPES = [
  { id: 'pvt_ltd', label: 'Pvt. Ltd.', sub: 'MCA Registered', doc: 'Requires: CIN + Company PAN + Class 3 DSC' },
  { id: 'proprietorship', label: 'Proprietorship', sub: 'Sole Owner', doc: 'Requires: Udyam / GSTIN + Proprietor PAN' },
  { id: 'llp', label: 'LLP', sub: 'Limited Liability', doc: 'Requires: LLPIN + Firm PAN + Partner Aadhaar' },
  { id: 'partnership', label: 'Partnership', sub: 'Registered Deed', doc: 'Requires: Firm PAN + Registered Partnership Deed' },
  { id: 'opc', label: 'OPC', sub: 'Single Director', doc: 'Requires: CIN + Company PAN + Director DSC' },
  { id: 'public_ltd', label: 'Public / PSU', sub: 'Govt. / Public Co.', doc: 'Requires: Entity PAN + Incorporation / PSU Cert.' },
] as const;

const GEM_CATEGORIES: { name: string; icon: string; type: 'Products' | 'Services' }[] = [
  // Products
  { name: 'IT & Electronics', icon: '💻', type: 'Products' },
  { name: 'Office & Stationery', icon: '📎', type: 'Products' },
  { name: 'Medical & Healthcare', icon: '🏥', type: 'Products' },
  { name: 'Electrical & Solar', icon: '⚡', type: 'Products' },
  { name: 'Furniture & Fixtures', icon: '🪑', type: 'Products' },
  { name: 'Vehicles & EVs', icon: '🚚', type: 'Products' },
  { name: 'Safety & PPE Gear', icon: '🦺', type: 'Products' },
  { name: 'Construction Materials', icon: '🧱', type: 'Products' },
  // Services (from GeM Service Categories)
  ...GEM_SERVICE_GROUPS.map((g) => ({ name: g.name, icon: g.icon, type: 'Services' as const })),
];

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  'IT & Electronics': ['Laptops & Desktops', 'CCTV & Surveillance', 'Printers & Scanners', 'Networking Switches', 'Biometric Attendance', 'UPS & Inverters', 'Smart Interactive Panels', 'Servers & Storage', 'LED Displays'],
  'Office & Stationery': ['Photocopier Paper (A4)', 'Toner & Cartridges', 'Files & Folders', 'Shredders & Laminators', 'Whiteboards & Notice Boards', 'ID Cards & Lanyards', 'Desk Organizers', 'Stamp & Seals'],
  'Medical & Healthcare': ['Diagnostic Kits', 'Hospital Beds & Stretchers', 'Surgical Consumables', 'Medical Oxygen & Cylinders', 'ICU Monitors', 'Pathology Lab Equipment', 'Wheelchairs & Mobility', 'Dental Chairs'],
  'Electrical & Solar': ['Solar Rooftop Plants', 'Solar Street Lights', 'LED Flood & Street Lights', 'HT/LT Cables & Wiring', 'Distribution Transformers', 'DG Sets & Generators', 'Split & Window ACs', 'Electrical Panels & Switchgear'],
  'Furniture & Fixtures': ['Executive Office Chairs', 'Modular Workstations', 'Steel Almirahs & Lockers', 'Classroom Desks & Benches', 'Conference Tables', 'Waiting Area Sofas', 'Library Racks & Shelving', 'Laboratory Tables'],
  'Vehicles & EVs': ['E-Rickshaws & EVs', 'Ambulances & Utility Vans', 'Forklifts & Material Handling', 'Tyres & Auto Spare Parts', 'GPS Tracking Devices', 'Electric Scooters & Carts', 'Tractor & Agri Vehicles', 'Fire Tender Vehicles'],
  'Safety & PPE Gear': ['Fire Extinguishers', 'PPE Kits & Sanitizers', 'Safety Helmets & Shoes', 'Reflective Jackets', 'Uniforms & Raincoats', 'Traffic Cones & Barricades', 'First Aid Kits', 'Gas Detectors & Alarms'],
  'Construction Materials': ['Interlocking Paver Blocks', 'Cement & TMT Steel Bars', 'Waterproofing Chemicals', 'HDPE & PVC Pipes', 'Sanitary & Plumbing Fittings', 'Paints & Primers', 'Prefab Portacabins', 'Bitumen & Aggregates'],
  ...Object.fromEntries(GEM_SERVICE_GROUPS.map((g) => [g.name, g.services])),
};

const TURNOVER_SLABS = [
  { label: 'Under ₹50 Lakh', lakh: 25 },
  { label: '₹50 Lakh – ₹1 Cr', lakh: 75 },
  { label: '₹1 Cr – ₹5 Cr', lakh: 300 },
  { label: '₹5 Cr – ₹25 Cr', lakh: 1500 },
  { label: '₹25 Cr – ₹50 Cr', lakh: 3750 },
  { label: '₹50 Cr+', lakh: 6000 },
];

const EXP_SLABS = [
  { label: 'Startup (< 1 Year)', years: 0 },
  { label: '1 – 3 Years', years: 2 },
  { label: '3 – 5 Years', years: 4 },
  { label: '5 – 10 Years', years: 7 },
  { label: '10+ Years', years: 10 },
];

const GOVT_ORDER_SLABS = ['None / First-time', '1 – 5 Orders', '5 – 20 Orders', '20+ Orders'];
const HIGHEST_ORDER_SLABS = ['Under ₹5 Lakh', '₹5 Lakh – ₹25 Lakh', '₹25 Lakh – ₹1 Cr', '₹1 Cr – ₹5 Cr', '₹5 Cr+'];
const PAST_BUYERS = ['Central Govt.', 'State Govt.', 'PSU / Defense', 'AIIMS / Hospitals', 'IIT / Universities'];
const PAST_PROOFS = ['GeM CRAC', 'PO / Work Order', 'Completion Cert.'];
const MSME_TYPES: MsmeType[] = ['Micro', 'Small', 'Medium'];
const ISO_STANDARDS = ['ISO 9001:2015', 'ISO 14001', 'ISO 27001', 'ISO 45001', 'ISO 13485', 'ISO 20000'];

const MAX_VALUE_PRESETS: { short: string; label: string; lakh: number | null }[] = [
  { short: '₹5L', label: 'Up to ₹5 Lakhs (Direct / L1)', lakh: 5 },
  { short: '₹25L', label: 'Up to ₹25 Lakhs', lakh: 25 },
  { short: '₹50L', label: 'Up to ₹50 Lakhs', lakh: 50 },
  { short: '₹1 Cr', label: 'Up to ₹1 Crore', lakh: 100 },
  { short: '₹5 Cr', label: 'Up to ₹5 Crore', lakh: 500 },
  { short: '₹10 Cr+', label: '₹10 Crore+ / No Limit', lakh: null },
];

export default function BusinessForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { t, profile, session, businesses, refresh, setActive, features } = useSession();
  const kwLimit = Math.max(2, features?.keyword_limit ?? 2);
  const editing = businesses.find((b) => b.id === id);
  const isClient = profile?.role === 'consultant';
  const firstEver = !editing && businesses.length === 0;

  const [step, setStep] = useState(1);

  // Screen 1
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  // Screen 2
  const [companyType, setCompanyType] = useState<string>('pvt_ltd');
  // Screen 3
  const [upNotify, setUpNotify] = useState(false);
  // Screen 4
  const [offeringType, setOfferingType] = useState<OfferingType>('Both');
  const [catFilter, setCatFilter] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>(['IT & Electronics']);
  // Screen 5
  const [selectedKeywords, setSelectedKeywords] = useState<string[]>([]);
  const [kwSearch, setKwSearch] = useState('');
  const [kwTab, setKwTab] = useState('All');
  const [dropdownGroup, setDropdownGroup] = useState<string>(GEM_SERVICE_GROUPS[0].name);
  // Screen 6
  const [turnoverLakh, setTurnoverLakh] = useState<number>(300);
  const [expYears, setExpYears] = useState<number>(2);
  const [pastOrders, setPastOrders] = useState<string>('1 – 5 Orders');
  const [highestOrder, setHighestOrder] = useState<string>('₹5 Lakh – ₹25 Lakh');
  const [buyerTypes, setBuyerTypes] = useState<string[]>(['State Govt.']);
  const [proofDocs, setProofDocs] = useState<string[]>(['GeM CRAC', 'PO / Work Order']);
  const [contractNo, setContractNo] = useState('');
  // Screen 7
  const [isMse, setIsMse] = useState(false);
  const [msmeCat, setMsmeCat] = useState<MsmeType>('Micro');
  const [udyamNo, setUdyamNo] = useState('');
  const [isStartup, setIsStartup] = useState(false);
  const [dpiitNo, setDpiitNo] = useState('');
  const [isIso, setIsIso] = useState(false);
  const [isoStandards, setIsoStandards] = useState<string[]>([]);
  // Screen 8
  const [maxValueLakh, setMaxValueLakh] = useState<number | null>(50);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem('ts.upWaitlist').then((v) => {
      if (v === '1') setUpNotify(true);
    });
  }, []);

  useEffect(() => {
    if (profile?.full_name) setFullName((c) => c || profile.full_name || '');
    if (!editing) return;
    setBusinessName(editing.name || '');
    if (editing.firm_type) setCompanyType(editing.firm_type);
    if (editing.keywords?.length) setSelectedKeywords(editing.keywords.slice(0, kwLimit));
    if (editing.turnover_lakh != null) setTurnoverLakh(Number(editing.turnover_lakh));
    if (editing.experience_years != null) setExpYears(Number(editing.experience_years));
    setIsMse(Boolean(editing.is_mse));
    if (editing.msme_category === 'small') setMsmeCat('Small');
    else if (editing.msme_category === 'medium') setMsmeCat('Medium');
    else setMsmeCat('Micro');
    setUdyamNo(editing.udyam ?? '');
    setIsStartup(Boolean(editing.is_startup));
    setDpiitNo(editing.dpiit_number ?? '');
    const certs = editing.certifications ?? [];
    setIsIso(certs.length > 0);
    setIsoStandards(certs);
    setMaxValueLakh(editing.max_value_lakh != null ? Number(editing.max_value_lakh) : null);
    if (editing.notes && GOVT_ORDER_SLABS.includes(editing.notes)) setPastOrders(editing.notes);
  }, [editing, profile, kwLimit]);

  const keywordPool = useMemo(() => {
    const out: { keyword: string; category: string }[] = [];
    const seen = new Set<string>();
    for (const cat of selectedCategories) {
      for (const kw of CATEGORY_KEYWORDS[cat] ?? []) {
        if (!seen.has(kw)) {
          seen.add(kw);
          out.push({ keyword: kw, category: cat });
        }
      }
    }
    return out;
  }, [selectedCategories]);

  const filteredCategories = useMemo(() => {
    const q = catFilter.trim().toLowerCase();
    return GEM_CATEGORIES.filter((c) => {
      const typeOk = offeringType === 'Both' || c.type === offeringType;
      const qOk = !q || c.name.toLowerCase().includes(q);
      return typeOk && qOk;
    });
  }, [catFilter, offeringType]);

  const filteredKeywords = useMemo(() => {
    const q = kwSearch.trim().toLowerCase();
    return keywordPool.filter((k) => {
      const tabOk = kwTab === 'All' || k.category === kwTab;
      const qOk = !q || k.keyword.toLowerCase().includes(q);
      return tabOk && qOk;
    });
  }, [keywordPool, kwTab, kwSearch]);

  const dropdownGroupOptions = useMemo(() => {
    const allowedCats = GEM_CATEGORIES.filter((c) => offeringType === 'Both' || c.type === offeringType);
    const prioritized = [
      ...allowedCats.filter((c) => selectedCategories.includes(c.name)),
      ...allowedCats.filter((c) => !selectedCategories.includes(c.name)),
    ];
    return prioritized.map((c) => ({
      value: c.name,
      label: `${c.icon} ${c.name}`,
      sub: `${(CATEGORY_KEYWORDS[c.name] ?? []).length} ${c.type === 'Services' ? 'services' : 'items'}`,
    }));
  }, [offeringType, selectedCategories]);

  const activeDropdownGroup = useMemo(() => {
    if (dropdownGroupOptions.some((o) => o.value === dropdownGroup)) return dropdownGroup;
    return dropdownGroupOptions[0]?.value ?? '';
  }, [dropdownGroupOptions, dropdownGroup]);

  const dropdownServiceOptions = useMemo(
    () =>
      (CATEGORY_KEYWORDS[activeDropdownGroup] ?? []).map((kw) => ({
        value: kw,
        label: kw,
        sub: selectedKeywords.includes(kw) ? 'Selected ✓ (tap to remove)' : activeDropdownGroup,
      })),
    [activeDropdownGroup, selectedKeywords],
  );

  const selectGroupFromDropdown = (groupName: string) => {
    setDropdownGroup(groupName);
    setKwTab(groupName);
    setSelectedCategories((cur) => (cur.includes(groupName) ? cur : [...cur, groupName]));
  };

  const changeOfferingType = (role: OfferingType) => {
    setOfferingType(role);
    const allowed = new Set(GEM_CATEGORIES.filter((c) => role === 'Both' || c.type === role).map((c) => c.name));
    const nextCats = selectedCategories.filter((c) => allowed.has(c));
    setSelectedCategories(nextCats);
    const validKws = new Set(nextCats.flatMap((c) => CATEGORY_KEYWORDS[c] ?? []));
    setSelectedKeywords((kws) => kws.filter((k) => validKws.has(k)));
    if (kwTab !== 'All' && !nextCats.includes(kwTab)) setKwTab('All');
  };

  const toggleCategory = (name: string) => {
    setSelectedCategories((cur) => {
      const next = cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name];
      const valid = new Set(next.flatMap((c) => CATEGORY_KEYWORDS[c] ?? []));
      setSelectedKeywords((kws) => kws.filter((k) => valid.has(k)));
      if (kwTab !== 'All' && !next.includes(kwTab)) setKwTab('All');
      return next;
    });
  };

  const toggleKeyword = (kw: string) => {
    setSelectedKeywords((cur) => {
      if (cur.includes(kw)) return cur.filter((k) => k !== kw);
      if (cur.length >= kwLimit) {
        Alert.alert('Keyword Limit', `Max ${kwLimit} keywords allowed — tap a selected one to swap.`);
        return cur;
      }
      return [...cur, kw];
    });
  };

  const toggleStr = (arr: string[], setArr: React.Dispatch<React.SetStateAction<string[]>>, val: string) => {
    setArr(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const canContinue = useMemo(() => {
    if (step === 1) return Boolean(fullName.trim() && businessName.trim());
    if (step === 2) return Boolean(companyType);
    if (step === 4) return selectedCategories.length > 0;
    if (step === 5) return selectedKeywords.length > 0;
    return true;
  }, [step, fullName, businessName, companyType, selectedCategories, selectedKeywords]);

  const smartHint = useMemo(() => {
    if (turnoverLakh <= 25 || expYears === 0 || pastOrders.includes('None')) {
      return 'Eligible for Startup / Micro-MSE turnover & experience relaxation.';
    }
    if (turnoverLakh >= 3750) {
      return 'Qualified for High-Value Ministry, PSU & National BOQ Bids.';
    }
    if (pastOrders === '20+ Orders' || proofDocs.includes('GeM CRAC')) {
      return 'CRAC & Past Performance ready — strong match for 50%–80% GeM experience bids.';
    }
    return 'Strong fit for GeM Custom Bids & MSE-reserved tenders.';
  }, [turnoverLakh, expYears, pastOrders, proofDocs]);

  const unlockedBenefits = useMemo(() => {
    const list: string[] = [];
    if (isMse) list.push('EMD Exemption + MSE Preference');
    if (isStartup) list.push('Turnover & Exp. Relaxation');
    if (isIso) list.push(isoStandards.length ? `Higher Tech Score (${isoStandards.length} ISO)` : 'Higher Technical Bid Score');
    if (!list.length) list.push('Standard GeM Direct & Bid Access');
    return list;
  }, [isMse, isStartup, isIso, isoStandards]);

  const saveAndFinish = async () => {
    const cleanUdyam = upper(udyamNo);
    if (isMse && cleanUdyam && !RX.udyam.test(cleanUdyam)) {
      return Alert.alert(t('error'), t('invalidUdyam'));
    }
    const ownerId = profile?.id ?? session?.user?.id;
    if (!ownerId) return Alert.alert(t('error'), t('error'));

    const bizTypes =
      offeringType === 'Products'
        ? ['manufacturer', 'trader']
        : offeringType === 'Services'
          ? ['service']
          : ['manufacturer', 'trader', 'service'];

    const pastOrderEntries: PastOrder[] =
      pastOrders !== 'None / First-time'
        ? [{ buyer: buyerTypes.join(', ') || 'Govt.', item: `${pastOrders} (${highestOrder})${contractNo.trim() ? ` • ${contractNo.trim()}` : ''}`, year: new Date().getFullYear(), value_lakh: 0 }]
        : [];

    const row: Partial<Business> & Record<string, unknown> = {
      name: businessName.trim(),
      contact_person: fullName.trim(),
      firm_type: companyType,
      sources: ['GEM'],
      business_types: bizTypes,
      keywords: selectedKeywords,
      products: selectedCategories.join(', '),
      turnover_lakh: turnoverLakh,
      turnover_y1: turnoverLakh,
      experience_years: expYears,
      max_value_lakh: maxValueLakh,
      is_mse: isMse,
      msme_category: isMse ? msmeCat.toLowerCase() : null,
      udyam: isMse && cleanUdyam ? cleanUdyam : null,
      is_startup: isStartup,
      dpiit_number: isStartup && dpiitNo.trim() ? upper(dpiitNo) : null,
      certifications: isIso ? isoStandards : [],
      past_orders: pastOrderEntries,
      whatsapp_alerts: true,
      notes: pastOrders,
    };

    setSaving(true);
    let bizId = editing?.id ?? '';
    try {
      if (ownerId === 'dev-user-id') {
        await AsyncStorage.setItem('ts.devProfileName', fullName.trim());
        bizId = editing?.id || `dev-biz-${Date.now()}`;
        const savedObj = { ...row, id: bizId, owner_id: ownerId, user_id: ownerId, active: true } as Business;
        const nextList = editing
          ? businesses.map((b) => (b.id === bizId ? savedObj : b))
          : [...businesses, savedObj];
        await AsyncStorage.setItem('ts.devBizList', JSON.stringify(nextList));
        await AsyncStorage.setItem('ts.devBiz', JSON.stringify(savedObj));
        // Profile save ke baad auto-fetch nahi hoga — Tenders tab par button dabane par fetch chalega
      } else {
        if (!isClient && fullName.trim()) {
          await backendFetch('/api/auth/profile', {
            method: 'PUT',
            body: JSON.stringify({ full_name: fullName.trim(), onboarded: true }),
          });
        }
        const saved = editing
          ? await backendFetch<{ item: { id: string } }>(`/api/businesses/${encodeURIComponent(editing.id)}`, {
              method: 'PATCH',
              body: JSON.stringify(row),
            })
          : await backendFetch<{ item: { id: string } }>('/api/businesses', {
              method: 'POST',
              body: JSON.stringify(row),
            });
        bizId = saved.item.id;
      }

      await refresh();
      await setActive(bizId);
      setSaving(false);
      if (firstEver) router.replace('/welcome');
      else if (router.canGoBack()) router.back();
      else router.replace('/(tabs)');
    } catch (e) {
      setSaving(false);
      Alert.alert(t('error'), (e as Error)?.message ?? t('error'));
    }
  };

  const selectedCompanyObj = COMPANY_TYPES.find((c) => c.id === companyType);
  const selectedMaxObj = MAX_VALUE_PRESETS.find((p) => p.lakh === maxValueLakh) ?? MAX_VALUE_PRESETS[2];
  const activeCertCount = [isMse, isStartup, isIso].filter(Boolean).length;
  const pct = step <= TOTAL_INPUT_STEPS ? Math.round((step / TOTAL_INPUT_STEPS) * 100) : 100;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }} edges={['top', 'left', 'right', 'bottom']}>
      {/* FIXED WIZARD HEADER */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => {
              if (step > 1 && step <= TOTAL_INPUT_STEPS) setStep((s) => s - 1);
              else if (step === 9) setStep(8);
              else if (router.canGoBack()) router.back();
            }}
            style={[styles.backBtn, step === 1 && !router.canGoBack() && { opacity: 0 }]}
          >
            <Ionicons name="chevron-back" size={20} color={colors.navy} />
          </Pressable>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Logo size={30} />
            <Text style={styles.brandWord}>
              <Text style={{ color: colors.navy }}>Tender</Text>
              <Text style={{ color: colors.saffron }}>Ninja</Text>
            </Text>
          </View>

          <View style={[styles.stepPill, step === 9 && { backgroundColor: colors.greenSoft }]}>
            <Text style={[styles.stepPillText, step === 9 && { color: colors.green }]}>
              {step <= TOTAL_INPUT_STEPS ? `Step ${step} of ${TOTAL_INPUT_STEPS}` : 'Completed'}
            </Text>
          </View>
        </View>

        <View style={{ marginTop: 10 }}>
          <Progress value={pct} />
        </View>
      </View>

      {/* SCREEN STAGE */}
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.stage} keyboardShouldPersistTaps="handled">

          {/* STEP 1: NAME & BUSINESS NAME */}
          {step === 1 && (
            <View style={styles.stepWrap}>
              <View>
                <View style={styles.welcomeTag}>
                  <Text style={styles.welcomeTagText}>● Welcome to TenderNinja</Text>
                </View>
                <Text style={styles.h1}>Let&apos;s set up your profile</Text>
                <Text style={styles.sub}>Tell us who you are so we can personalize your GeM tender feed.</Text>

                <Text style={[styles.label, { marginTop: 18 }]}>Full Name *</Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="e.g. Rajesh Sharma"
                  placeholderTextColor={colors.sub}
                  style={styles.input}
                />

                <Text style={[styles.label, { marginTop: 14 }]}>Business / Firm Name *</Text>
                <TextInput
                  value={businessName}
                  onChangeText={setBusinessName}
                  placeholder="e.g. Apex Infra Solutions Pvt. Ltd."
                  placeholderTextColor={colors.sub}
                  style={styles.input}
                />
              </View>

              <View style={styles.previewCard}>
                <View style={styles.previewIcon}>
                  <Ionicons name="flash" size={20} color={colors.saffron} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.previewTitle} numberOfLines={1}>
                    {fullName.trim() ? `Hi ${fullName.trim()}, ready to win GeM tenders!` : 'Hi there, ready to win GeM tenders!'}
                  </Text>
                  <Text style={styles.previewSub} numberOfLines={1}>
                    {businessName.trim() ? `Setting up alerts for ${businessName.trim()}` : 'Takes under 60 seconds to unlock matched bids.'}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* STEP 2: TYPE OF COMPANY */}
          {step === 2 && (
            <View style={styles.stepWrap}>
              <View>
                <Text style={styles.h1}>Select your company type</Text>
                <Text style={styles.sub}>Official constitution as registered on GeM Portal</Text>

                <View style={styles.grid2}>
                  {COMPANY_TYPES.map((ct) => {
                    const active = companyType === ct.id;
                    return (
                      <Pressable
                        key={ct.id}
                        onPress={() => setCompanyType(ct.id)}
                        style={[styles.selectCard, active && styles.selectCardBlue]}
                      >
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text style={styles.cardTitle}>{ct.label}</Text>
                          <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={active ? colors.navy2 : colors.border} />
                        </View>
                        <Text style={font.tiny}>{ct.sub}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.infoBanner}>
                <Ionicons name="document-text" size={18} color={colors.navy2} />
                <Text style={styles.infoBannerText}>
                  {selectedCompanyObj?.doc ?? 'Tap your entity type to view GeM verification docs.'}
                </Text>
              </View>
            </View>
          )}

          {/* STEP 3: TENDER PORTALS */}
          {step === 3 && (
            <View style={styles.stepWrap}>
              <View>
                <Text style={styles.h1}>Choose your tender portals</Text>
                <Text style={styles.sub}>We continuously scan active government procurement portals</Text>

                <View style={[styles.portalCard, { borderColor: colors.navy2, borderWidth: 2, marginTop: 16 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={styles.portalLogoNavy}><Text style={{ color: colors.white, fontWeight: '800' }}>GeM</Text></View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={font.h3}>GeM Portal</Text>
                        <View style={styles.liveBadge}><Text style={styles.liveBadgeText}>LIVE</Text></View>
                      </View>
                      <Text style={font.tiny}>Government e-Marketplace (All India)</Text>
                    </View>
                    <Ionicons name="checkmark-circle" size={24} color={colors.navy2} />
                  </View>
                  <View style={styles.portalFoot}>
                    <Text style={font.tiny}>Direct L1, Custom Bids & BOQ</Text>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.navy2 }}>Active Default</Text>
                  </View>
                </View>

                <View style={[styles.portalCard, { marginTop: 10, paddingVertical: 12, backgroundColor: '#F8FAFC' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={[styles.portalLogoSaffron, { width: 38, height: 38 }]}><Text style={{ color: colors.saffron, fontWeight: '800', fontSize: 12 }}>UP</Text></View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[font.h3, { fontSize: 14, color: colors.text }]}>UP e-Tender</Text>
                        <View style={styles.soonBadge}><Text style={styles.soonBadgeText}>SOON</Text></View>
                      </View>
                      <Text style={font.tiny} numberOfLines={1}>etender.up.nic.in</Text>
                    </View>
                    <Pressable
                      onPress={async () => {
                        const next = !upNotify;
                        setUpNotify(next);
                        await AsyncStorage.setItem('ts.upWaitlist', next ? '1' : '0');
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: upNotify ? colors.green : colors.saffron,
                        backgroundColor: upNotify ? colors.greenSoft : colors.white,
                      }}
                    >
                      <Ionicons name={upNotify ? 'checkmark' : 'notifications-outline'} size={13} color={upNotify ? colors.green : colors.saffron} />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: upNotify ? colors.green : colors.saffron }}>
                        {upNotify ? 'Joined' : 'Notify Me'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>

              <View style={styles.mutedNote}>
                <Ionicons name="information-circle-outline" size={16} color={colors.sub} />
                <Text style={[font.tiny, { flex: 1 }]}>GeM covers 1,00,000+ Govt. buyers across Central & State ministries.</Text>
              </View>
            </View>
          )}

          {/* STEP 4: BUSINESS CATEGORY (PRODUCTS & SERVICES) */}
          {step === 4 && (
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.h1}>What do you supply on GeM?</Text>
                <View style={styles.countBadge}><Text style={styles.countBadgeText}>{selectedCategories.length} selected</Text></View>
              </View>

              <View style={styles.segmented}>
                {(['Products', 'Services', 'Both'] as OfferingType[]).map((r) => (
                  <Pressable key={r} onPress={() => changeOfferingType(r)} style={[styles.segBtn, offeringType === r && styles.segActive]}>
                    <Text style={[styles.segText, offeringType === r && { color: colors.white }]}>{r}</Text>
                  </Pressable>
                ))}
              </View>

              {offeringType !== 'Products' ? (
                <Select
                  label="Select GeM Service Group (Dropdown)"
                  value={selectedCategories.find((c) => GEM_SERVICE_GROUPS.some((g) => g.name === c)) ?? ''}
                  options={GEM_SERVICE_GROUPS.map((g) => ({
                    value: g.name,
                    label: `${g.icon} ${g.name}`,
                    sub: `${g.services.length} services`,
                  }))}
                  placeholder="Pick a GeM service group..."
                  searchPlaceholder="Search service group..."
                  onChange={selectGroupFromDropdown}
                />
              ) : null}

              <TextInput
                value={catFilter}
                onChangeText={setCatFilter}
                placeholder={
                  offeringType === 'Products'
                    ? 'Search GeM Product categories (e.g. IT, Solar)...'
                    : offeringType === 'Services'
                      ? 'Search GeM Service categories (e.g. Manpower, AMC)...'
                      : 'Search Products & Services categories...'
                }
                placeholderTextColor={colors.sub}
                style={styles.input}
              />

              {offeringType === 'Both' ? (
                (['Products', 'Services'] as const).map((groupType) => {
                  const items = filteredCategories.filter((c) => c.type === groupType);
                  if (!items.length) return null;
                  return (
                    <View key={groupType} style={{ gap: 6 }}>
                      <Text style={styles.groupHeading}>{groupType === 'Products' ? '📦 GeM Products' : '🛠️ GeM Services'}</Text>
                      <View style={styles.grid2}>
                        {items.map((cat) => {
                          const active = selectedCategories.includes(cat.name);
                          return (
                            <Pressable key={cat.name} onPress={() => toggleCategory(cat.name)} style={[styles.catCard, active && styles.selectCardSaffron]}>
                              <Text style={{ fontSize: 16 }}>{cat.icon}</Text>
                              <Text style={[styles.catName, { flex: 1 }]} numberOfLines={2}>{cat.name}</Text>
                              {active ? <Ionicons name="checkmark-circle" size={18} color={colors.saffron} /> : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  );
                })
              ) : (
                <View style={styles.grid2}>
                  {filteredCategories.map((cat) => {
                    const active = selectedCategories.includes(cat.name);
                    return (
                      <Pressable key={cat.name} onPress={() => toggleCategory(cat.name)} style={[styles.catCard, active && styles.selectCardSaffron]}>
                        <Text style={{ fontSize: 16 }}>{cat.icon}</Text>
                        <Text style={[styles.catName, { flex: 1 }]} numberOfLines={2}>{cat.name}</Text>
                        {active ? <Ionicons name="checkmark-circle" size={18} color={colors.saffron} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* STEP 5: PICK YOUR TENDER KEYWORDS */}
          {step === 5 && (
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.h1}>Choose your tender keywords</Text>
                  <Text style={styles.sub}>Pick up to {kwLimit} keywords from your chosen GeM categories.</Text>
                </View>
                <View style={styles.kwCounter}>
                  <Text style={styles.kwCounterText}>{selectedKeywords.length} / {kwLimit}</Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {Array.from({ length: kwLimit }).map((_, idx) => {
                  const kw = selectedKeywords[idx];
                  return kw ? (
                    <Pressable key={kw} onPress={() => toggleKeyword(kw)} style={styles.kwSlotFilled}>
                      <Text style={{ color: colors.white, fontSize: 12, fontWeight: '700' }}>{kw}</Text>
                      <Ionicons name="close" size={14} color={colors.white} />
                    </Pressable>
                  ) : (
                    <View key={`slot-${idx}`} style={styles.kwSlotEmpty}>
                      <Text style={{ color: colors.sub, fontSize: 11, fontWeight: '600' }}>Slot {idx + 1} • Tap below</Text>
                    </View>
                  );
                })}
              </View>

              <View style={{ gap: 10 }}>
                <Select
                  label="1. Select Category / Service Group"
                  value={activeDropdownGroup}
                  options={dropdownGroupOptions}
                  placeholder="Select group..."
                  searchPlaceholder="Search group..."
                  onChange={selectGroupFromDropdown}
                />
                <Select
                  label={`2. Select from ${activeDropdownGroup || 'Group'}`}
                  value=""
                  options={dropdownServiceOptions}
                  placeholder={`Choose service / keyword (${dropdownServiceOptions.length})...`}
                  searchPlaceholder="Search services in this group..."
                  onChange={toggleKeyword}
                />
              </View>

              <TextInput
                value={kwSearch}
                onChangeText={setKwSearch}
                placeholder="Search keywords (e.g. CCTV, Solar, AMC)..."
                placeholderTextColor={colors.sub}
                style={styles.input}
              />

              {selectedCategories.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {['All', ...selectedCategories].map((tab) => (
                    <Pressable key={tab} onPress={() => setKwTab(tab)} style={[styles.tabPill, kwTab === tab && { backgroundColor: colors.navy }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: kwTab === tab ? colors.white : colors.sub }}>{tab}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {filteredKeywords.map((item) => {
                  const active = selectedKeywords.includes(item.keyword);
                  return (
                    <Pressable key={item.keyword} onPress={() => toggleKeyword(item.keyword)} style={[styles.kwChip, active && styles.selectCardSaffron]}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.navy }}>{item.keyword}</Text>
                      <Ionicons name={active ? 'checkmark-circle' : 'add'} size={16} color={active ? colors.saffron : colors.sub} />
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {/* STEP 6: TURNOVER & PAST GOVT. EXPERIENCE */}
          {step === 6 && (
            <View style={styles.stepWrap}>
              <View style={{ gap: 14 }}>
                <View>
                  <Text style={styles.h1}>Turnover & experience</Text>
                  <Text style={styles.sub}>Matches you with tenders where you meet technical eligibility</Text>
                </View>

                <View>
                  <Text style={styles.label}>Annual Turnover</Text>
                  <View style={styles.wrapRow}>
                    {TURNOVER_SLABS.map((s) => (
                      <Pressable key={s.label} onPress={() => setTurnoverLakh(s.lakh)} style={[styles.pill, turnoverLakh === s.lakh && styles.pillNavy]}>
                        <Text style={[styles.pillTxt, turnoverLakh === s.lakh && { color: colors.white }]}>{s.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View>
                  <Text style={styles.label}>Years in Operation</Text>
                  <View style={styles.wrapRow}>
                    {EXP_SLABS.map((s) => (
                      <Pressable key={s.label} onPress={() => setExpYears(s.years)} style={[styles.pill, expYears === s.years && styles.pillNavy]}>
                        <Text style={[styles.pillTxt, expYears === s.years && { color: colors.white }]}>{s.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View>
                  <Text style={styles.label}>Past Govt. / GeM Supply Experience</Text>
                  <View style={styles.wrapRow}>
                    {GOVT_ORDER_SLABS.map((s) => (
                      <Pressable key={s} onPress={() => setPastOrders(s)} style={[styles.pill, pastOrders === s && styles.pillNavy]}>
                        <Text style={[styles.pillTxt, pastOrders === s && { color: colors.white }]}>{s}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                {pastOrders !== 'None / First-time' ? (
                  <View style={styles.pastDetailsCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.navy }}>Past Performance Details (GeM Criteria)</Text>
                      <View style={styles.boostTag}><Text style={styles.boostTagText}>BOOSTS MATCH</Text></View>
                    </View>

                    <Text style={styles.subLabel}>Highest Single Govt. / GeM Order Value</Text>
                    <View style={styles.wrapRow}>
                      {HIGHEST_ORDER_SLABS.map((v) => (
                        <Pressable key={v} onPress={() => setHighestOrder(v)} style={[styles.miniPill, highestOrder === v && styles.pillNavy]}>
                          <Text style={[styles.miniPillTxt, highestOrder === v && { color: colors.white }]}>{v}</Text>
                        </Pressable>
                      ))}
                    </View>

                    <Text style={styles.subLabel}>Govt. Buyers Supplied To</Text>
                    <View style={styles.wrapRow}>
                      {PAST_BUYERS.map((b) => {
                        const on = buyerTypes.includes(b);
                        return (
                          <Pressable key={b} onPress={() => toggleStr(buyerTypes, setBuyerTypes, b)} style={[styles.miniPill, on && styles.pillNavy]}>
                            <Text style={[styles.miniPillTxt, on && { color: colors.white }]}>{b}</Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Text style={styles.subLabel}>Proof Documents Available</Text>
                    <View style={styles.wrapRow}>
                      {PAST_PROOFS.map((d) => {
                        const on = proofDocs.includes(d);
                        return (
                          <Pressable key={d} onPress={() => toggleStr(proofDocs, setProofDocs, d)} style={[styles.miniPill, on && { backgroundColor: colors.greenSoft, borderColor: colors.green }]}>
                            <Text style={[styles.miniPillTxt, on && { color: colors.green }]}>{on ? `✓ ${d}` : d}</Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Text style={styles.subLabel}>Recent GeM Contract / PO No. (Optional)</Text>
                    <TextInput
                      value={contractNo}
                      onChangeText={setContractNo}
                      placeholder="e.g. GEMC-5116877XXXXXXXX"
                      placeholderTextColor={colors.sub}
                      autoCapitalize="characters"
                      style={styles.input}
                    />
                  </View>
                ) : null}
              </View>

              <View style={styles.infoBanner}>
                <Ionicons name="flash" size={18} color={colors.navy2} />
                <Text style={styles.infoBannerText}>{smartHint}</Text>
              </View>
            </View>
          )}

          {/* STEP 7: CERTIFICATIONS & GeM BENEFITS */}
          {step === 7 && (
            <View style={styles.stepWrap}>
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.h1}>Certifications & benefits</Text>
                    <Text style={styles.sub}>Toggle registrations to unlock GeM exemptions</Text>
                  </View>
                  <View style={styles.stepPill}><Text style={styles.stepPillText}>{activeCertCount} Unlocked</Text></View>
                </View>

                <View style={[styles.certCard, isMse && { borderColor: colors.green }]}>
                  <Toggle label="MSME (Udyam Registered)" value={isMse} onChange={setIsMse} />
                  <Text style={font.tiny}>Micro, Small & Medium Enterprises certificate</Text>
                  {isMse ? (
                    <View style={{ marginTop: 10, gap: 8 }}>
                      <Text style={styles.benefitPillGreen}>✓ Unlocks EMD Exemption & MSE Purchase Preference on GeM</Text>
                      <View style={styles.wrapRow}>
                        {MSME_TYPES.map((m) => (
                          <Pressable key={m} onPress={() => setMsmeCat(m)} style={[styles.miniPill, msmeCat === m && styles.pillNavy]}>
                            <Text style={[styles.miniPillTxt, msmeCat === m && { color: colors.white }]}>{m}</Text>
                          </Pressable>
                        ))}
                      </View>
                      <TextInput
                        value={udyamNo}
                        onChangeText={setUdyamNo}
                        placeholder="Optional: Udyam No. (UDYAM-UP-00-0000000)"
                        placeholderTextColor={colors.sub}
                        autoCapitalize="characters"
                        style={styles.input}
                      />
                    </View>
                  ) : null}
                </View>

                <View style={[styles.certCard, isStartup && { borderColor: colors.navy2 }]}>
                  <Toggle label="DPIIT Recognized Startup" value={isStartup} onChange={setIsStartup} />
                  <Text style={font.tiny}>Startup India (DIPP) recognition certificate</Text>
                  {isStartup ? (
                    <View style={{ marginTop: 10, gap: 8 }}>
                      <Text style={styles.benefitPillBlue}>⚡ Unlocks Prior Turnover & Experience Relaxation on GeM</Text>
                      <TextInput
                        value={dpiitNo}
                        onChangeText={setDpiitNo}
                        placeholder="Optional: DPIIT Certificate No. (e.g. DIPP123456)"
                        placeholderTextColor={colors.sub}
                        autoCapitalize="characters"
                        style={styles.input}
                      />
                    </View>
                  ) : null}
                </View>

                <View style={[styles.certCard, isIso && { borderColor: colors.saffron }]}>
                  <Toggle
                    label="ISO Certified"
                    value={isIso}
                    onChange={(v) => {
                      setIsIso(v);
                      if (v && isoStandards.length === 0) setIsoStandards(['ISO 9001:2015']);
                    }}
                  />
                  <Text style={font.tiny}>Quality, Environment, Security & Safety standards</Text>
                  {isIso ? (
                    <View style={{ marginTop: 10, gap: 8 }}>
                      <Text style={styles.benefitPillSaffron}>✓ Higher Technical Bid Score</Text>
                      <View style={styles.wrapRow}>
                        {ISO_STANDARDS.map((iso) => {
                          const active = isoStandards.includes(iso);
                          return (
                            <Pressable key={iso} onPress={() => toggleStr(isoStandards, setIsoStandards, iso)} style={[styles.miniPill, active && styles.pillNavy]}>
                              <Text style={[styles.miniPillTxt, active && { color: colors.white }]}>{iso}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}
                </View>
              </View>

              <Text style={[font.tiny, { textAlign: 'center' }]}>Optional — you can skip if not registered yet</Text>
            </View>
          )}

          {/* STEP 8: MAXIMUM TENDER VALUE */}
          {step === 8 && (
            <View style={styles.stepWrap}>
              <View style={{ gap: 14 }}>
                <View>
                  <Text style={styles.h1}>Max tender value you target</Text>
                  <Text style={styles.sub}>Set the highest single bid amount you want alerts for</Text>
                </View>

                <View style={styles.maxValueHero}>
                  <View>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: '#B7C8E4', letterSpacing: 1 }}>SELECTED TARGET CAP</Text>
                    <Text style={{ fontSize: 22, fontWeight: '800', color: colors.white, marginTop: 4 }}>{selectedMaxObj.label}</Text>
                  </View>
                  <View style={styles.rupeeBox}><Text style={{ fontSize: 20, fontWeight: '800', color: colors.saffron }}>₹</Text></View>
                </View>

                <Text style={styles.label}>Quick Presets</Text>
                <View style={styles.grid2}>
                  {MAX_VALUE_PRESETS.map((p) => {
                    const active = maxValueLakh === p.lakh;
                    return (
                      <Pressable key={p.short} onPress={() => setMaxValueLakh(p.lakh)} style={[styles.presetBtn, active && { backgroundColor: colors.saffron, borderColor: colors.saffron }]}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: active ? colors.white : colors.navy }}>{p.short}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Text style={[font.tiny, { textAlign: 'center' }]}>You can adjust your tender value filters anytime inside the app.</Text>
            </View>
          )}

          {/* STEP 9: SUMMARY & SAVE */}
          {step === 9 && (
            <View style={{ gap: 12 }}>
              <View style={styles.summaryHero}>
                <View style={styles.summaryCheck}>
                  <Ionicons name="checkmark" size={22} color={colors.green} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: colors.saffron, letterSpacing: 1 }}>SETUP COMPLETE</Text>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: colors.white }} numberOfLines={1}>Welcome, {fullName.trim()}!</Text>
                  <Text style={{ fontSize: 12, color: '#B7C8E4' }} numberOfLines={1}>{businessName.trim()}</Text>
                </View>
              </View>

              <View style={styles.kwSummaryBox}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.navy, marginBottom: 6 }}>🎯 YOUR TENDER ALERT KEYWORDS</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {selectedKeywords.map((kw) => (
                    <View key={kw} style={styles.kwBadge}><Text style={{ color: colors.white, fontSize: 12, fontWeight: '700' }}>#{kw}</Text></View>
                  ))}
                </View>
              </View>

              <View style={styles.grid2}>
                <SummaryCell label="Company Type" val={selectedCompanyObj?.label ?? companyType} />
                <SummaryCell label="Portals" val={upNotify ? 'GeM + UP Waitlist' : 'GeM (Live)'} />
                <SummaryCell label="Categories" val={`${selectedCategories.length} (${offeringType})`} />
                <SummaryCell label="Max Value" val={selectedMaxObj.label} />
              </View>

              <View style={styles.infoBanner}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: colors.navy }}>UNLOCKED GeM BENEFITS</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {unlockedBenefits.map((b) => (
                      <Text key={b} style={{ fontSize: 11, fontWeight: '700', color: colors.navy2 }}>✓ {b}</Text>
                    ))}
                  </View>
                </View>
              </View>
            </View>
          )}
        </ScrollView>

        {/* FIXED FOOTER */}
        <View style={styles.footer}>
          {step <= TOTAL_INPUT_STEPS ? (
            <Button
              title={step === TOTAL_INPUT_STEPS ? 'Finish & View Profile' : 'Continue'}
              onPress={() => setStep((s) => s + 1)}
              disabled={!canContinue}
              variant="saffron"
              icon="arrow-forward"
            />
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title={firstEver ? 'Save & Unlock Tenders' : t('save')}
                  onPress={saveAndFinish}
                  loading={saving}
                  variant="saffron"
                  icon="checkmark-circle-outline"
                />
              </View>
              <Button title="Edit" onPress={() => setStep(1)} variant="secondary" />
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SummaryCell({ label, val }: { label: string; val: string }) {
  return (
    <View style={styles.sumCell}>
      <Text style={{ fontSize: 10, fontWeight: '700', color: colors.sub }}>{label.toUpperCase()}</Text>
      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.navy, marginTop: 2 }} numberOfLines={1}>{val}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: colors.white, paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(3), borderBottomWidth: 1, borderBottomColor: colors.border },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  brandWord: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  stepPill: { backgroundColor: '#EBF3FD', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16 },
  stepPillText: { fontSize: 11, fontWeight: '800', color: colors.navy2 },
  stage: { flexGrow: 1, padding: space(4), paddingBottom: 24 },
  stepWrap: { flex: 1, justifyContent: 'space-between', gap: 16 },
  welcomeTag: { alignSelf: 'flex-start', backgroundColor: colors.saffronSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 16, marginBottom: 8 },
  welcomeTagText: { fontSize: 11, fontWeight: '700', color: colors.saffron },
  h1: { fontSize: 21, fontWeight: '800', color: colors.navy, letterSpacing: -0.3 },
  sub: { fontSize: 12, color: colors.sub, marginTop: 3, lineHeight: 17 },
  label: { fontSize: 12, fontWeight: '700', color: colors.navy, marginBottom: 6 },
  subLabel: { fontSize: 11, fontWeight: '700', color: colors.sub, marginTop: 4 },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 14, color: colors.text },
  previewCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.navy, borderRadius: radius.lg, padding: 14, ...shadow },
  previewIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: 'rgba(244,163,0,0.18)', alignItems: 'center', justifyContent: 'center' },
  previewTitle: { color: colors.white, fontWeight: '700', fontSize: 13 },
  previewSub: { color: '#B7C8E4', fontSize: 11, marginTop: 2 },
  grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  selectCard: { width: '48.5%', backgroundColor: colors.white, borderWidth: 2, borderColor: colors.border, borderRadius: radius.md, padding: 12, minHeight: 74, justifyContent: 'space-between' },
  selectCardBlue: { borderColor: colors.navy2, backgroundColor: '#EBF3FD' },
  selectCardSaffron: { borderColor: colors.saffron, backgroundColor: colors.saffronSoft },
  cardTitle: { fontSize: 13, fontWeight: '800', color: colors.navy },
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#EBF3FD', borderWidth: 1, borderColor: '#C9DDF8', borderRadius: radius.md, padding: 12 },
  infoBannerText: { flex: 1, fontSize: 12, fontWeight: '600', color: colors.navy },
  portalCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 14 },
  portalLogoNavy: { width: 42, height: 42, borderRadius: 10, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  portalLogoSaffron: { width: 42, height: 42, borderRadius: 10, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' },
  liveBadge: { backgroundColor: colors.greenSoft, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10 },
  liveBadgeText: { fontSize: 10, fontWeight: '800', color: colors.green },
  soonBadge: { backgroundColor: colors.saffronSoft, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10 },
  soonBadgeText: { fontSize: 9, fontWeight: '800', color: colors.saffron },
  portalFoot: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  mutedNote: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#EDF1F7', padding: 12, borderRadius: radius.md },
  countBadge: { backgroundColor: colors.navy, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14 },
  countBadgeText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  segmented: { flexDirection: 'row', backgroundColor: colors.border, borderRadius: radius.sm, padding: 3, gap: 4 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segActive: { backgroundColor: colors.navy },
  segText: { fontSize: 12, fontWeight: '700', color: colors.sub },
  groupHeading: { fontSize: 11, fontWeight: '800', color: colors.sub, letterSpacing: 0.4, marginTop: 4 },
  catCard: { width: '48.5%', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.border, borderRadius: radius.md, padding: 10 },
  catName: { fontSize: 12, fontWeight: '700', color: colors.navy },
  kwCounter: { backgroundColor: colors.saffronSoft, borderWidth: 1, borderColor: colors.saffron, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14 },
  kwCounterText: { fontSize: 11, fontWeight: '800', color: colors.saffron },
  kwSlotFilled: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.saffron, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm },
  kwSlotEmpty: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm },
  tabPill: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14 },
  kwChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18 },
  pillNavy: { backgroundColor: colors.navy, borderColor: colors.navy },
  pillTxt: { fontSize: 12, fontWeight: '700', color: colors.navy },
  miniPill: { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
  miniPillTxt: { fontSize: 11, fontWeight: '700', color: colors.navy },
  pastDetailsCard: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: '#C9DDF8', borderRadius: radius.lg, padding: 12, gap: 8 },
  boostTag: { backgroundColor: '#EBF3FD', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  boostTagText: { fontSize: 9, fontWeight: '800', color: colors.navy2 },
  certCard: { backgroundColor: colors.white, borderWidth: 2, borderColor: colors.border, borderRadius: radius.lg, padding: 12 },
  benefitPillGreen: { alignSelf: 'flex-start', backgroundColor: colors.greenSoft, color: colors.green, fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  benefitPillBlue: { alignSelf: 'flex-start', backgroundColor: '#EBF3FD', color: colors.navy2, fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  benefitPillSaffron: { alignSelf: 'flex-start', backgroundColor: colors.saffronSoft, color: colors.saffron, fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  maxValueHero: { backgroundColor: colors.navy, borderRadius: radius.lg, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', ...shadow },
  rupeeBox: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(244,163,0,0.2)', alignItems: 'center', justifyContent: 'center' },
  presetBtn: { width: '48.5%', backgroundColor: colors.white, borderWidth: 2, borderColor: colors.border, borderRadius: radius.md, paddingVertical: 12, alignItems: 'center' },
  summaryHero: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.navy, borderRadius: radius.lg, padding: 14 },
  summaryCheck: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' },
  kwSummaryBox: { backgroundColor: colors.saffronSoft, borderWidth: 1, borderColor: colors.saffron, borderRadius: radius.md, padding: 12 },
  kwBadge: { backgroundColor: colors.saffron, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  sumCell: { width: '48.5%', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 10 },
  footer: { backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: space(4), paddingVertical: space(3) },
});
