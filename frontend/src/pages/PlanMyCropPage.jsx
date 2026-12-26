import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import {
  getCropPlanningRecommendations,
  selectCropForFarm,
  getUnifiedFarmContext,
  recommendFarmPortfolios,
  approveUnifiedPlan,
} from '../services/api';
import { clearCachedFarmContext } from '../services/farmContextCache';
import './PlanMyCropPage.css';

export default function PlanMyCropPage() {
  const { currentLang } = useLanguage();
  const navigate = useNavigate();

  // Recommendation-First Dynamic Land Allocation State (no mandatory crop-count selector)
  const [additionalMode, setAdditionalMode] = useState('none'); // 'none' | 'low_management' | 'all_suitable'
  const [hasPond, setHasPond] = useState(false);
  const [pondAreaAcres, setPondAreaAcres] = useState('0.5');
  const [portfolioResult, setPortfolioResult] = useState(null);
  const [selectedActivities, setSelectedActivities] = useState([]);
  const [ignoredActivities, setIgnoredActivities] = useState([]);
  const [expandedCropCodes, setExpandedCropCodes] = useState({});
  // Single source of truth: { [cropCode]: string | number } — ONLY selected crops live here
  const [cropAllocations, setCropAllocations] = useState({});

  const toggleCropDetails = (cropCode) => {
    setExpandedCropCodes((prev) => ({ ...prev, [cropCode]: !prev[cropCode] }));
  };

  // Localized strings for Recommendation-First Dynamic Allocation & Detailed Breakdown
  const isTe = String(currentLang || 'en').startsWith('te');
  const isHi = String(currentLang || 'en').startsWith('hi');
  const allocUi = isTe
    ? {
        summaryTitle: 'భూమి కేటాయింపు సారాంశం',
        clearAll: 'అన్నీ క్లియర్ చేయండి',
        total: 'మొత్తం',
        allocated: 'కేటాయించినది',
        remaining: 'మిగిలినది',
        overBy: 'అదనంగా',
        ac: 'ఎకరాలు',
        overErr: (t) => `మొత్తం కేటాయించిన భూమి మీ అందుబాటులో ఉన్న ${t} ఎకరాలను మించిపోయింది.`,
        recTitle: 'సిఫార్సు చేయబడిన పంటలు',
        recSub: 'మీకు కావలసిన పంటలను ఎంచుకొని, ప్రతి పంటకు ఎన్ని ఎకరాలు కేటాయించాలో నిర్ణయించండి. కొంత భూమిని ఖాళీగా కూడా ఉంచవచ్చు.',
        selectBtn: '+ ఎంచుకోండి',
        removeBtn: 'తొలగించండి',
        noLandLeft: 'భూమి మిగలలేదు',
        seasonLbl: 'కాలం',
        durationLbl: 'వ్యవధి',
        estCost: 'అంచనా ఖర్చు',
        estNetReturn: 'అంచనా నికర రాబడి',
        viewDetails: 'పూర్తి వివరాలు ▾',
        hideDetails: 'వివరాలు దాచు ▴',
        acresToAlloc: 'కేటాయించాల్సిన ఎకరాలు:',
        maxRem: (m) => `(గరిష్టంగా ${m} ఎకరాలు మిగిలాయి)`,
        useRem: (m) => `మిగిలినది వాడండి (${m} ఎకరాలు)`,
        whyTitle: 'ఈ పంటను ఎందుకు సిఫార్సు చేస్తున్నాము?',
        whySoil: (s, c) => `${s} నేల ${c} పంటకు నీటి పారుదల మరియు నేల పరిస్థితులను బట్టి అనుకూలంగా ఉంటుంది.`,
        whySeason: (sn) => `${sn} కాలం ఈ పంటకు తగిన ప్రాంతాలలో అనుకూలంగా ఉంటుంది.`,
        whyDiv: 'ఇతర పంటలతో కలిపి వైవిధ్య సాగుకు ఇది మంచి ఎంపిక.',
        reqTitle: 'సాగు అవసరాలు',
        soilLbl: 'నేల',
        soilVal: (s) => `${s} నేల; నీటి పారుదల పరిశీలించాలి`,
        waterLbl: 'నీటి అవసరం',
        sowingLbl: 'విత్తే సమయం',
        sowingVal: 'స్థానిక AEO తో ధృవీకరించండి',
        finTitle: (a) => `ఆర్థిక అంచనాలు (${a} ఎకరాలకు)`,
        invLbl: 'సాగు పెట్టుబడి',
        grossLbl: 'మొత్తం రాబడి (లాభం కాదు)',
        netLbl: 'అంచనా నికర రాబడి',
        finNote: (a) => `ఈ అంచనాలు ${a} ఎకరాలకు లెక్కించబడ్డాయి; పెట్టుబడి పెట్టే ముందు స్థానిక విత్తనాలు, ఎరువులు, కూలి మరియు మార్కెట్ ధరలను నిర్ధారించుకోండి.`,
        riskTitle: 'ఈ సిఫార్సును ఏవి ప్రభావితం చేయవచ్చు?',
        riskRainHigh: (p) => `అధిక వర్షం అవకాశం (${p}%) — నీరు నిల్వ ఉండకుండా మరియు శిలీంధ్ర తెగుళ్లపై జాగ్రత్త.`,
        riskRainGen: 'అకాల వర్షాలు లేదా పొడి వాతావరణం నీటి అవసరాలను మరియు దిగుబడిని మార్చవచ్చు.',
        riskDrain: 'నల్లరేగడి నేలలో నీరు నిల్వ ఉంటే వేర్ల ఆరోగ్యం దెబ్బతినవచ్చు.',
        riskHeat: (t) => `అధిక ఉష్ణోగ్రత (${t}°C) కీలక దశల్లో వేడి ఒత్తిడిని పెంచవచ్చు.`,
        riskMarket: 'స్థానిక మార్కెట్ ధరల మార్పులు నికర రాబడిని ప్రభావితం చేయవచ్చు.',
        relTitle: 'ఈ సమాచారం ఎంత నమ్మదగినది?',
        confBadge: (c) => `${c} విశ్వాసం`,
        relBody: (miss) => `నేల రకం మరియు కాలం అందుబాటులో ఉన్నాయి, కానీ ${miss} వివరాలు అందుబాటులో లేవు.`,
        missFallback: 'నేల పరీక్ష ఫలితాలు మరియు ప్రస్తుత స్థానిక మార్కెట్ ధరలు',
        sourceLbl: 'మూలం',
        approveBtn: '✓ ప్రణాళికను ఆమోదించి నా పొలానికి వెళ్లండి',
        savingBtn: '⏳ సేవ్ అవుతోంది...',
        addOptTitle: 'మీ పొలానికి అదనపు ఆదాయ అవకాశాలు',
        addOptSub: 'ఇవి పూర్తిగా ఐచ్ఛికం — నచ్చిన వాటిని జోడించండి లేదా వదిలేయండి.',
        addActBtn: '+ జోడించు',
        addedActBtn: '✓ జోడించబడింది',
        ignoreBtn: 'వదిలేయి',
        ignoredBtn: 'వదిలేయబడింది',
      }
    : isHi
    ? {
        summaryTitle: 'भूमि आवंटन सारांश',
        clearAll: 'सभी हटाएं',
        total: 'कुल',
        allocated: 'आवंटित',
        remaining: 'शेष',
        overBy: 'अधिक',
        ac: 'एकड़',
        overErr: (t) => `कुल आवंटित भूमि आपकी उपलब्ध ${t} एकड़ से अधिक है।`,
        recTitle: 'अनुशंसित फसलें',
        recSub: 'अपनी पसंद की फसलें चुनें और तय करें कि प्रत्येक में कितने एकड़ बोने हैं। कुछ भूमि खाली भी छोड़ सकते हैं।',
        selectBtn: '+ चुनें',
        removeBtn: 'हटाएं',
        noLandLeft: 'भूमि शेष नहीं',
        seasonLbl: 'मौसम',
        durationLbl: 'अवधि',
        estCost: 'अनुमानित लागत',
        estNetReturn: 'अनुमानित शुद्ध आय',
        viewDetails: 'पूरी जानकारी ▾',
        hideDetails: 'जानकारी छुपाएं ▴',
        acresToAlloc: 'आवंटित एकड़:',
        maxRem: (m) => `(अधिकतम ${m} एकड़ शेष)`,
        useRem: (m) => `शेष का उपयोग करें (${m} एकड़)`,
        whyTitle: 'हम यह फसल क्यों सुझा रहे हैं?',
        whySoil: (s, c) => `${s} मिट्टी जल निकासी के अनुसार ${c} के लिए उपयुक्त हो सकती है।`,
        whySeason: (sn) => `${sn} मौसम इस फसल के लिए अनुकूल है।`,
        whyDiv: 'विविधीकरण के लिए यह अच्छा विकल्प है।',
        reqTitle: 'खेती की आवश्यकताएं',
        soilLbl: 'मिट्टी',
        soilVal: (s) => `${s} मिट्टी; जल निकासी जांचें`,
        waterLbl: 'पानी की जरूरत',
        sowingLbl: 'बुवाई का समय',
        sowingVal: 'स्थानीय AEO से पुष्टि करें',
        finTitle: (a) => `वित्तीय अनुमान (${a} एकड़ के लिए)`,
        invLbl: 'खेती निवेश',
        grossLbl: 'कुल आय (लाभ नहीं)',
        netLbl: 'अनुमानित शुद्ध आय',
        finNote: (a) => `यह अनुमान ${a} एकड़ के लिए है; निवेश से पहले स्थानीय लागत और मंडी भाव की पुष्टि करें।`,
        riskTitle: 'इसे क्या प्रभावित कर सकता है?',
        riskRainHigh: (p) => `अधिक बारिश की संभावना (${p}%) — जलभराव से सावधान रहें।`,
        riskRainGen: 'असामान्य बारिश या सूखा सिंचाई और उपज को प्रभावित कर सकता है।',
        riskDrain: 'काली मिट्टी में जलभराव से जड़ों को नुकसान हो सकता है।',
        riskHeat: (t) => `उच्च तापमान (${t}°C) से फसल पर गर्मी का तनाव हो सकता है।`,
        riskMarket: 'मंडी भाव में बदलाव से शुद्ध आय बदल सकती है।',
        relTitle: 'यह जानकारी कितनी विश्वसनीय है?',
        confBadge: (c) => `${c} भरोसा`,
        relBody: (miss) => `मिट्टी और मौसम उपलब्ध हैं, लेकिन ${miss} उपलब्ध नहीं हैं।`,
        missFallback: 'मिट्टी जांच रिपोर्ट और ताज़ा मंडी भाव',
        sourceLbl: 'स्रोत',
        approveBtn: '✓ योजना मंजूर करें और मेरा खेत देखें',
        savingBtn: '⏳ सेव हो रहा है...',
        addOptTitle: 'आपके खेत के लिए अतिरिक्त आय के अवसर',
        addOptSub: 'ये पूरी तरह वैकल्पिक हैं — जोड़ें या छोड़ें।',
        addActBtn: '+ जोड़ें',
        addedActBtn: '✓ जोड़ा गया',
        ignoreBtn: 'छोड़ें',
        ignoredBtn: 'छोड़ा गया',
      }
    : {
        summaryTitle: 'Land Allocation Summary',
        clearAll: 'Clear All',
        total: 'Total',
        allocated: 'Allocated',
        remaining: 'Remaining',
        overBy: 'Over by',
        ac: 'ac',
        overErr: (t) => `Total allocated acreage exceeds your available ${t} acres. Please reduce an allocation before approving.`,
        recTitle: 'Recommended Crops for Your Farm',
        recSub: 'Select the crops you want and decide how many acres to allocate to each. You can leave land unallocated.',
        selectBtn: '+ Select',
        removeBtn: 'Remove',
        noLandLeft: 'No land left',
        seasonLbl: 'Season',
        durationLbl: 'Duration',
        estCost: 'Est. Cost',
        estNetReturn: 'Est. Net Return',
        viewDetails: 'View full details ▾',
        hideDetails: 'Hide details ▴',
        acresToAlloc: 'Acres to allocate:',
        maxRem: (m) => `(max ${m} ac remaining)`,
        useRem: (m) => `Use Remaining (${m} ac)`,
        whyTitle: 'Why are we recommending this crop?',
        whySoil: (s, c) => `${s} soil can be suitable for ${c}, depending on drainage and actual soil conditions.`,
        whySeason: (sn) => `${sn} season fits this crop in suitable growing regions.`,
        whyDiv: 'Can be considered as a diversification option alongside other crops.',
        reqTitle: 'Growing requirements',
        soilLbl: 'Soil',
        soilVal: (s) => `${s} soil; drainage needs check`,
        waterLbl: 'Water demand',
        sowingLbl: 'Sowing window',
        sowingVal: 'Confirm locally verified dates with AEO',
        finTitle: (a) => `Financial estimates (for ${a} acre${a === 1 ? '' : 's'})`,
        invLbl: 'Cultivation investment',
        grossLbl: 'Gross revenue (not profit)',
        netLbl: 'Estimated net return',
        finNote: (a) => `Estimates scaled proportionally to ${a} ac; verify local seed, input, labor costs and mandi prices before investing.`,
        riskTitle: 'What could affect this recommendation?',
        riskRainHigh: (p) => `High rain probability (${p}%) — watch for waterlogging and fungal pressure.`,
        riskRainGen: 'Unusual rainfall or dry spells can shift irrigation needs and yield.',
        riskDrain: 'Poor drainage or waterlogging in black soil can affect root health.',
        riskHeat: (t) => `High temperature (${t}°C) may increase heat stress during sensitive stages.`,
        riskMarket: 'Changes in local mandi/market prices can change actual net return.',
        relTitle: 'How reliable is this information?',
        confBadge: (c) => `${c} CONFIDENCE`,
        relBody: (miss) => `Soil type and season are available, but ${miss} may be missing.`,
        missFallback: 'lab soil measurements and current local market prices',
        sourceLbl: 'Source',
        approveBtn: '✓ Approve Plan & Go to My Farm',
        savingBtn: '⏳ Saving...',
        addOptTitle: 'Additional opportunities for your farm',
        addOptSub: 'These are optional and separate from your main crops. Add or ignore each suggestion.',
        addActBtn: '+ Add Activity',
        addedActBtn: '✓ Added to Plan',
        ignoreBtn: 'Ignore',
        ignoredBtn: 'Ignored',
      };

  // Decimal-safe helpers (integer hundredths avoid floating-point drift like 0.1 + 0.2 !== 0.3)
  const toHundredths = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round(n * 100);
  };
  const fromHundredths = (h) => Number((h / 100).toFixed(2));
  const formatAcres = (h) => {
    const val = fromHundredths(h);
    return Number.isInteger(val) ? String(val) : String(val);
  };

  // Form State
  const [acres, setAcres] = useState(2);
  const [soilType, setSoilType] = useState('BLACK'); // 'BLACK' | 'RED'
  const [location, setLocation] = useState(null); // { latitude, longitude, label }
  const [locLoading, setLocLoading] = useState(true);
  const [locError, setLocError] = useState(null);
  const [existingFields, setExistingFields] = useState([]);
  const [selectedFieldId, setSelectedFieldId] = useState(null);

  // Submission State
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [expandedIndex, setExpandedIndex] = useState(0);

  // Confirmation Step State
  const [selectedCropConfirm, setSelectedCropConfirm] = useState(null);
  const [plantedToday, setPlantedToday] = useState(true);
  const [cropAgeDays, setCropAgeDays] = useState(1);
  const [submittingCrop, setSubmittingCrop] = useState(false);
  const [modalError, setModalError] = useState(null);

  // Farmer Context Pre-load
  useEffect(() => {
    try {
      const saved = localStorage.getItem('kisaansathi_farmer_profile');
      if (saved) {
        const p = JSON.parse(saved);
        if (p.phone) {
          getUnifiedFarmContext({ phone: p.phone }).then((ctx) => {
            if (ctx?.success) {
              if (ctx.farm?.default_soil_type) setSoilType(ctx.farm.default_soil_type);
              if (ctx.farm?.total_area) setAcres(Number(ctx.farm.total_area));
              if (ctx.fields && ctx.fields.length > 0) {
                setExistingFields(ctx.fields);
                setSelectedFieldId(ctx.fields[0].id);
              }
            }
          }).catch(() => { });
        }
      }
    } catch { }
  }, []);

  // Translations dictionary for Plan My Crop
  const texts = {
    en: {
      pageTitle: 'Plan My Crop',
      pageSubtitle: 'Find the most profitable and suitable crops tailored to your land, soil, and season.',
      howMuchLand: 'How much land do you have?',
      acresLabel: 'Acres',
      soilTypeHeading: 'Select Soil Type',
      blackSoilTitle: 'Black Soil',
      blackSoilSubtitle: 'High moisture retention, clayey, ideal for cotton & pulses',
      redSoilTitle: 'Red Soil',
      redSoilSubtitle: 'Well-drained, loamy/chalka, ideal for groundnut & vegetables',
      locationHeading: 'Your Location',
      locatingText: 'Detecting your farm location...',
      locationDetected: 'Location automatically detected',
      locationDenied: 'Location access was not granted. Using regional agro-climatic defaults.',
      retryLocation: 'Retry GPS Detection',
      btnGetSuggestions: 'Get Crop Suggestions',
      btnLoading: 'Analyzing Soil & Season with AI...',
      resultsHeading: 'Recommended Crops for Your Land',
      contextLocation: 'Location',
      contextSeason: 'Season',
      contextSoil: 'Soil',
      contextLand: 'Land Area',
      whySuitable: 'Why this suits your land:',
      investmentHeading: 'Estimated Investment',
      returnHeading: 'Estimated Return',
      perAcre: 'Per Acre',
      forYourLand: 'For your',
      estimatedTag: 'Estimated',
      durationLabel: 'Duration to Harvest:',
      keyRiskLabel: 'Key Care / Risk:',
      govSupportTitle: 'Government Support & Schemes',
      whatSupports: 'What it supports:',
      howToApply: 'Where/how to apply:',
      sourceLabel: 'Verified Source:',
      govNotice: 'Government support information is provided for guidance. Final eligibility and subsidies are subject to official verification by the Agriculture Department.',
      planAnother: '← Plan Another Plot',
      continueWithCrop: 'Continue with',
      confirmTitle: "You're starting with",
      confirmSubtitle: 'Your crop plan will now be added to My Farm as an active crop cycle.',
      didYouPlantToday: 'Did you plant this crop today?',
      yesStartedToday: 'Yes, started today (Day 1)',
      noPlantedEarlier: '⏳ No, I planted it earlier',
      whenPlanted: 'How many days ago did you plant?',
      daysAgo: 'days ago',
      confirmAddBtn: '✓ Confirm & Add to My Farm',
      changeCropBtn: '← Change Crop',
      submittingText: 'Adding to your farm...',
      existingFieldContext: 'Planning for:',
    },
    te: {
      pageTitle: 'పంట ప్రణాళిక (Plan My Crop)',
      pageSubtitle: 'మీ నేల రకం, భూమి విస్తీర్ణం మరియు ప్రస్తుత కాలానికి సరిపోయే లాభదాయకమైన పంటల సలహాలు.',
      howMuchLand: 'మీకు ఎంత భూమి ఉంది?',
      acresLabel: 'ఎకరాలు',
      soilTypeHeading: 'నేల రకాన్ని ఎంచుకోండి',
      blackSoilTitle: 'నల్లరేగడి నేల (Black Soil)',
      blackSoilSubtitle: 'తేమ నిల్వ సామర్థ్యం ఎక్కువ, పత్తి మరియు పప్పుధాన్యాలకు అనుకూలం',
      redSoilTitle: 'ఎర్ర నేల (Red Soil)',
      redSoilSubtitle: 'తేలికపాటి గరప నేల, వేరుశనగ మరియు కూరగాయలకు శ్రేష్టం',
      locationHeading: 'మీ స్థానం (Location)',
      locatingText: 'మీ పొలం స్థానాన్ని గుర్తిస్తున్నాము...',
      locationDetected: 'స్థానం స్వయంచాలకంగా గుర్తించబడింది',
      locationDenied: 'లొకేషన్ అనుమతి లభించలేదు. ప్రాంతీయ సాధారణ సమాచారం ఉపయోగించబడుతుంది.',
      retryLocation: 'మళ్లీ గుర్తించు',
      btnGetSuggestions: 'పంటల సిఫార్సులు పొందండి',
      btnLoading: 'నేల మరియు కాలాన్ని విశ్లేషిస్తున్నాము...',
      resultsHeading: 'మీ భూమికి సిఫార్సు చేయబడిన పంటలు',
      contextLocation: 'ప్రాంతం',
      contextSeason: 'కాలం',
      contextSoil: 'నేల రకం',
      contextLand: 'భూమి విస్తీర్ణం',
      whySuitable: 'ఈ పంట ఎందుకు అనుకూలం:',
      investmentHeading: 'అంచనా పెట్టుబడి',
      returnHeading: 'అంచనా రాబడి',
      perAcre: 'ఎకరానికి',
      forYourLand: 'మీ',
      estimatedTag: 'అంచనా',
      durationLabel: 'పంట కాల పరిమితి:',
      keyRiskLabel: 'జాగ్రత్తలు / చీడపీడల నియంత్రణ:',
      govSupportTitle: 'ప్రభుత్వ సహాయం & పథకాలు',
      whatSupports: 'పథకం ప్రయోజనం:',
      howToApply: 'ఎలా దరఖాస్తు చేసుకోవాలి:',
      sourceLabel: 'ధృవీకరించిన మూలం:',
      govNotice: 'ప్రభుత్వ పథకాల సమాచారం అవగాహన కొరకు మాత్రమే. తుది అర్హత మరియు రాయితీలను వ్యవసాయ శాఖ అధికారులు ధృవీకరిస్తారు.',
      planAnother: '← మరొక పొలానికి ప్రణాళిక చేయండి',
      continueWithCrop: 'ఈ పంటతో కొనసాగించండి',
      confirmTitle: 'మీరు ఎంచుకున్న పంట:',
      confirmSubtitle: 'ఈ పంట ప్రణాళిక మీ "నా పొలం" లో చేర్చబడుతుంది.',
      didYouPlantToday: 'మీరు ఈ పంటను ఈరోజే వేశారా?',
      yesStartedToday: 'అవును, ఈరోజే వేశాను (1వ రోజు)',
      noPlantedEarlier: '⏳ లేదు, ముందే వేశాను',
      whenPlanted: 'ఎన్ని రోజుల క్రితం వేశారు?',
      daysAgo: 'రోజుల క్రితం',
      confirmAddBtn: '✓ నిర్ధారించి నా పొలంలో చేర్చండి',
      changeCropBtn: '← వేరే పంట ఎంచుకోండి',
      submittingText: 'మీ పొలంలో చేరుస్తున్నాము...',
      existingFieldContext: 'ఎంచుకున్న పొలం:',
    },
    hi: {
      pageTitle: 'फसल योजना (Plan My Crop)',
      pageSubtitle: 'अपनी जमीन, मिट्टी और मौसम के अनुसार सबसे उपयुक्त और लाभदायक फसलों की जानकारी पाएं।',
      howMuchLand: 'आपके पास कितनी जमीन है?',
      acresLabel: 'एकड़',
      soilTypeHeading: 'मिट्टी का प्रकार चुनें',
      blackSoilTitle: 'काली मिट्टी (Black Soil)',
      blackSoilSubtitle: 'नमी सोखने वाली गहरी मिट्टी, कपास और दलहन के लिए उत्तम',
      redSoilTitle: 'लाल मिट्टी (Red Soil)',
      redSoilSubtitle: 'भुरभुरी, जल निकासी वाली मिट्टी, मूंगफली और सब्जियों के लिए सही',
      locationHeading: 'आपका स्थान (Location)',
      locatingText: 'आपके खेत का स्थान खोजा जा रहा है...',
      locationDetected: 'स्थान स्वतः पहचाना गया',
      locationDenied: 'स्थान अनुमति नहीं मिली। क्षेत्रीय मानक उपयोग किए जा रहे हैं।',
      retryLocation: 'पुनः प्रयास करें',
      btnGetSuggestions: 'उपयुक्त फसल सुझाव देखें',
      btnLoading: 'मिट्टी और मौसम का विश्लेषण जारी है...',
      resultsHeading: 'आपकी भूमि के लिए अनुशंसित फसलें',
      contextLocation: 'स्थान',
      contextSeason: 'मौसम',
      contextSoil: 'मिट्टी',
      contextLand: 'जमीन का रकबा',
      whySuitable: 'यह फसल क्यों उपयुक्त है:',
      investmentHeading: 'अनुमानित लागत / निवेश',
      returnHeading: 'अनुमानित आय / मुनाफा',
      perAcre: 'प्रति एकड़',
      forYourLand: 'आपके',
      estimatedTag: 'अनुमानित',
      durationLabel: 'फसल अवधि:',
      keyRiskLabel: 'मुख्य सावधानी / कीट नियंत्रण:',
      govSupportTitle: 'सरकारी योजनाएं और सहायता',
      whatSupports: 'योजना से लाभ:',
      howToApply: 'आवेदन प्रक्रिया:',
      sourceLabel: 'सत्यापित स्रोत:',
      govNotice: 'सरकारी सहायता की जानकारी मार्गदर्शन हेतु है। अंतिम पात्रता कृषि विभाग द्वारा सत्यापित की जाती है।',
      planAnother: '← दूसरे खेत के लिए योजना बनाएं',
      continueWithCrop: 'इस फसल के साथ आगे बढ़ें',
      confirmTitle: 'आपकी चुनी हुई फसल:',
      confirmSubtitle: 'यह फसल योजना आपके "मेरा खेत" में जोड़ दी जाएगी।',
      didYouPlantToday: 'क्या आपने यह फसल आज बोई है?',
      yesStartedToday: 'हाँ, आज ही बोई (दिन 1)',
      noPlantedEarlier: '⏳ नहीं, पहले बोई थी',
      whenPlanted: 'कितने दिन पहले बोई थी?',
      daysAgo: 'दिन पहले',
      confirmAddBtn: '✓ पुष्टि करें और मेरे खेत में जोड़ें',
      changeCropBtn: '← दूसरी फसल चुनें',
      submittingText: 'खेत में जोड़ा जा रहा है...',
      existingFieldContext: 'खेत:',
    },
  };

  const t = texts[currentLang] || texts.en;

  // 1. Fetch Geolocation automatically on mount
  const detectLocation = () => {
    setLocLoading(true);
    setLocError(null);

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          setLocation({
            latitude: lat,
            longitude: lng,
            label: `${lat.toFixed(3)}°N, ${lng.toFixed(3)}°E`,
          });
          setLocLoading(false);
        },
        (err) => {
          console.warn('[CropPlanning] Geolocation error:', err.message);
          setLocError(t.locationDenied);
          // Graceful fallback coordinate (Telangana/Andhra central coordinates)
          setLocation({
            latitude: 17.448,
            longitude: 78.672,
            label: 'Hyderabad Region, Telangana (Default)',
          });
          setLocLoading(false);
        },
        { enableHighAccuracy: false, timeout: 8000 }
      );
    } else {
      setLocError(t.locationDenied);
      setLocation({
        latitude: 17.448,
        longitude: 78.672,
        label: 'Hyderabad Region, Telangana (Default)',
      });
      setLocLoading(false);
    }
  };

  useEffect(() => {
    detectLocation();
  }, []);

  // Handle + / - Acre Stepper
  const handleAcreChange = (delta) => {
    setAcres((prev) => {
      const next = prev + delta;
      if (next < 1) return 1;
      if (next > 50) return 50;
      return next;
    });
  };

  // Submit to API: Recommendation-first — returns ALL suitable crop candidates (no crop-count question)
  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError(null);
      setSelectedActivities([]);
      setIgnoredActivities([]);
      setCropAllocations({});

      const selectedExisting =
        existingFields && existingFields.length > 0
          ? existingFields.find((f) => f.id === selectedFieldId) || existingFields[0]
          : null;

      const effectiveAcres = Math.max(0.5, Number(acres) || 2);
      const effectiveSoil = soilType || 'BLACK';

      const plots = selectedExisting
        ? [
            {
              id: selectedExisting.id || 'plot-1',
              name: selectedExisting.name || 'Main Plot',
              area: effectiveAcres,
              soil_type: effectiveSoil,
              water_availability:
                selectedExisting.water_availability ||
                selectedExisting.irrigation_method ||
                'moderate',
            },
          ]
        : [
            {
              id: 'plot-1',
              name: 'Main Plot',
              area: effectiveAcres,
              soil_type: effectiveSoil,
              water_availability: 'moderate',
            },
          ];

      const res = await recommendFarmPortfolios({
        plots,
        latitude: location?.latitude,
        longitude: location?.longitude,
        requested_crop_count: null,
        additional_opportunities_mode: additionalMode,
        has_pond: hasPond,
        pond_area_acres: hasPond ? Math.max(0, Number(pondAreaAcres) || 0) : 0,
        language: currentLang || 'en',
      });

      if (res && res.success) {
        setResult(null);
        setPortfolioResult(res);
        setCropAllocations({});
      } else {
        setError('Could not generate your crop recommendations. Please try again.');
      }
    } catch (err) {
      console.error('Failed to get crop recommendations:', err);
      setError(err.message || 'Error communicating with agricultural planning engine.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setResult(null);
    setPortfolioResult(null);
    setSelectedActivities([]);
    setIgnoredActivities([]);
    setCropAllocations({});
    setError(null);
  };

  // Derived totals from single source of truth `cropAllocations`
  const totalFarmHundredths = toHundredths(acres);
  const selectedMainCropCodes = Object.keys(cropAllocations);
  const totalAllocatedHundredths = selectedMainCropCodes.reduce(
    (sum, code) => sum + toHundredths(cropAllocations[code]),
    0
  );
  const remainingHundredths = totalFarmHundredths - totalAllocatedHundredths;
  const isOverAllocated = totalAllocatedHundredths > totalFarmHundredths;
  const hasInvalidCropAllocation = selectedMainCropCodes.some(
    (code) => toHundredths(cropAllocations[code]) <= 0
  );

  // Select / Remove crop — strictly blocks adding when 0 land remains; releases land immediately on remove
  const toggleMainCropOption = (cropCode) => {
    setCropAllocations((prev) => {
      if (Object.prototype.hasOwnProperty.call(prev, cropCode)) {
        const next = { ...prev };
        delete next[cropCode];
        return next;
      }
      const currentlyAllocated = Object.values(prev).reduce(
        (sum, val) => sum + toHundredths(val),
        0
      );
      const avail = Math.max(0, totalFarmHundredths - currentlyAllocated);
      if (avail <= 0) {
        return prev; // Hard cap: cannot select another crop when no land remains
      }
      const defaultH = Math.min(100, avail); // Default 1 acre or remaining if < 1 acre
      return { ...prev, [cropCode]: fromHundredths(defaultH) };
    });
  };

  // Hard cap: clamps input so total allocated acreage can NEVER exceed total available farm land
  const updateCropAllocation = (cropCode, rawValue) => {
    setError(null);
    if (rawValue === '' || rawValue === null || rawValue === undefined) {
      setCropAllocations((prev) => ({ ...prev, [cropCode]: '' }));
      return;
    }
    const requestedH = toHundredths(rawValue);
    setCropAllocations((prev) => {
      const otherAllocatedH = Object.entries(prev).reduce(
        (sum, [code, val]) => (code === cropCode ? sum : sum + toHundredths(val)),
        0
      );
      const maxAllowedH = Math.max(0, totalFarmHundredths - otherAllocatedH);
      const clampedH = Math.min(requestedH, maxAllowedH);
      const nextVal = clampedH === requestedH ? rawValue : String(fromHundredths(clampedH));
      return { ...prev, [cropCode]: nextVal };
    });
  };

  const clearAllCropSelections = () => {
    setCropAllocations({});
    setError(null);
  };

  const toggleAddActivity = (enterpriseType) => {
    setIgnoredActivities((prev) => prev.filter((x) => x !== enterpriseType));
    setSelectedActivities((prev) =>
      prev.includes(enterpriseType) ? prev.filter((x) => x !== enterpriseType) : [...prev, enterpriseType]
    );
  };

  const ignoreActivity = (enterpriseType) => {
    setSelectedActivities((prev) => prev.filter((x) => x !== enterpriseType));
    setIgnoredActivities((prev) => (prev.includes(enterpriseType) ? prev : [...prev, enterpriseType]));
  };

  const buildDynamicSchedule = (crops, enterprises) => {
    const today = new Date();
    const addDays = (d) => {
      const copy = new Date(today);
      copy.setDate(copy.getDate() + d);
      return copy.toISOString().slice(0, 10);
    };
    const items = [];
    crops.forEach((c) => {
      items.push({
        kind: 'crop',
        name: c.item_name,
        due_date: addDays(0),
        task: `Land preparation & sowing for ${c.item_name}`,
      });
      items.push({
        kind: 'crop',
        name: c.item_name,
        due_date: addDays(14),
        task: `Check germination, weeds & first moisture review for ${c.item_name}`,
      });
      items.push({
        kind: 'crop',
        name: c.item_name,
        due_date: addDays(35),
        task: `Top-dressing / nutrient & pest check for ${c.item_name}`,
      });
    });
    enterprises.forEach((e) => {
      items.push({
        kind: 'enterprise',
        name: e.name,
        due_date: addDays(2),
        task: `Set up space & materials for ${e.name}`,
      });
      items.push({
        kind: 'enterprise',
        name: e.name,
        due_date: addDays(14),
        task: `Bi-weekly management & health check for ${e.name}`,
      });
    });
    return items.sort((a, b) => a.due_date.localeCompare(b.due_date));
  };

  const handleApproveUnifiedPlan = async () => {
    const allOptions =
      portfolioResult?.suitable_main_crop_options?.length > 0
        ? portfolioResult.suitable_main_crop_options
        : portfolioResult?.main_crop_plan || [];

    const chosenCrops = selectedMainCropCodes
      .map((code) => {
        const opt = allOptions.find((o) => o.crop_code === code);
        if (!opt) return null;
        return {
          ...opt,
          allocated_area_acres: fromHundredths(toHundredths(cropAllocations[code])),
        };
      })
      .filter(Boolean);

    if (chosenCrops.length === 0) {
      setError('Please select at least 1 crop and allocate acreage before approving your plan.');
      return;
    }
    if (hasInvalidCropAllocation) {
      setError('Each selected crop must have an allocated area greater than 0 acres.');
      return;
    }
    if (isOverAllocated) {
      setError(
        `Total allocated land (${formatAcres(totalAllocatedHundredths)} acres) exceeds your available ${formatAcres(totalFarmHundredths)} acres.`
      );
      return;
    }

    const chosenEnterprises = (portfolioResult?.additional_opportunities || []).filter((opp) =>
      selectedActivities.includes(opp.enterprise_type)
    );

    setSubmittingCrop(true);
    setError(null);

    let farmerPhone = '';
    let farmerName = 'Farmer';
    try {
      const saved = localStorage.getItem('kisaansathi_farmer_profile');
      if (saved) {
        const p = JSON.parse(saved);
        if (p.phone) farmerPhone = p.phone;
        if (p.name) farmerName = p.name;
      }
    } catch {}
    if (!farmerPhone) {
      setError('Please log in with your mobile number first to save your crop plan.');
      setSubmittingCrop(false);
      window.dispatchEvent(new Event('kisaansathi_open_auth_modal'));
      return;
    }

    try {
      const schedule = buildDynamicSchedule(chosenCrops, chosenEnterprises);

      const res = await approveUnifiedPlan({
        farmer_phone: farmerPhone,
        farmer_name: farmerName,
        total_acres: Number(acres) || 2,
        soil_type: soilType || 'BLACK',
        requested_crop_count: chosenCrops.length,
        selected_crops: chosenCrops,
        selected_enterprises: chosenEnterprises,
        schedule_items: schedule,
        target_season: portfolioResult?.season || null,
        latitude: location?.latitude,
        longitude: location?.longitude,
        location_name: location?.label || 'Farm Location',
      });

      if (!res?.success) {
        setError('Could not save your approved crop plan. Please try again.');
        return;
      }

      const createdCycleIds = (res.created_crop_cycles || []).map((c) => c.id).filter(Boolean);
      const savedEnterprises = res.created_enterprises || [];
      const firstCycle = res.created_crop_cycles?.[0];

      try {
        localStorage.setItem(
          'dharvani_approved_plan_cycle_ids',
          JSON.stringify({
            phone: farmerPhone,
            cycle_ids: createdCycleIds,
            enterprises: savedEnterprises,
            schedule,
            approved_at: new Date().toISOString(),
          })
        );
        localStorage.setItem(
          'kisaansathi_farmer_profile',
          JSON.stringify({
            phone: farmerPhone,
            name: farmerName,
            farm_id: res.farm?.id,
            field_id: res.field?.id,
            active_crop: chosenCrops.map((c) => c.item_name).join(', '),
            acres: Number(acres) || 2,
            soil_type: soilType,
            start_date: firstCycle?.sowing_date,
            day_number: 1,
          })
        );
      } catch {}

      // Invalidate cache so /farm fetches the newly approved active plan immediately
      clearCachedFarmContext(farmerPhone);

      navigate('/farm', {
        state: {
          cropAdded: true,
          cropName: chosenCrops.map((c) => c.item_name).join(', '),
          dayNumber: 1,
          acres: Number(acres) || 2,
          approvedCycleIds: createdCycleIds,
        },
      });
    } catch (err) {
      setError(err.message || 'Failed to save approved crop plan.');
    } finally {
      setSubmittingCrop(false);
    }
  };

  // Handler to initiate crop selection confirmation
  const handleSelectCrop = (rec) => {
    setSelectedCropConfirm(rec);
    setPlantedToday(true);
    setCropAgeDays(1);
    setModalError(null);
  };

  // Handler to confirm and persist crop selection
  const handleConfirmCropSelection = async () => {
    if (!selectedCropConfirm) return;
    try {
      setSubmittingCrop(true);
      setModalError(null);
      setError(null);

      // Get farmer profile from localStorage (never fall back to demo Ramesh account)
      let farmerPhone = '';
      let farmerName = 'Farmer';
      try {
        const saved = localStorage.getItem('kisaansathi_farmer_profile');
        if (saved) {
          const p = JSON.parse(saved);
          if (p.phone) farmerPhone = p.phone;
          if (p.name) farmerName = p.name;
        }
      } catch { }
      if (!farmerPhone) {
        setModalError('Please log in with your mobile number first to add this crop to your farm.');
        setSubmittingCrop(false);
        window.dispatchEvent(new Event('kisaansathi_open_auth_modal'));
        return;
      }

      const cropChosenName = selectedCropConfirm.crop_name || selectedCropConfirm.title || selectedCropConfirm.crop_name_en || 'Groundnut';

      const payload = {
        farmerPhone,
        farmerName,
        farmName: `${farmerName}'s Farm`,
        fieldName: selectedFieldId ? (existingFields.find(f => f.id === selectedFieldId)?.name || 'Main Field') : 'Main Field',
        fieldId: selectedFieldId || null,
        cropName: cropChosenName,
        areaAcres: Number(acres) || 2,
        landAreaAcres: Number(acres) || 2,
        soilType: soilType || 'BLACK',
        latitude: location?.latitude,
        longitude: location?.longitude,
        locationName: location?.label || 'Farm Location',
        plantedToday: Boolean(plantedToday),
        cropAgeDays: plantedToday ? 1 : (Number(cropAgeDays) || 1),
      };

      const res = await selectCropForFarm(payload);

      if (res && res.success) {
        // Update local farmer profile & approved plan cycle IDs so My Farm shows ONLY approved crop(s)
        try {
          if (res.crop_cycle?.id) {
            localStorage.setItem(
              'dharvani_approved_plan_cycle_ids',
              JSON.stringify({
                phone: farmerPhone,
                cycle_ids: [res.crop_cycle.id],
                approved_at: new Date().toISOString(),
              })
            );
          }
          const updatedProfile = {
            phone: farmerPhone,
            name: farmerName,
            farm_id: res.farm?.id,
            field_id: res.field?.id,
            active_crop: cropChosenName,
            acres: Number(acres) || 2,
            soil_type: soilType,
            start_date: res.crop_cycle?.sowing_date || res.crop_cycle?.start_date,
            day_number: res.day_number || (plantedToday ? 1 : Number(cropAgeDays)),
          };
          localStorage.setItem('kisaansathi_farmer_profile', JSON.stringify(updatedProfile));
        } catch { }

        // Navigate to My Farm with success toast state
        // Invalidate cache so /farm fetches the newly approved active plan immediately
      clearCachedFarmContext(farmerPhone);

      navigate('/farm', {
          state: {
            cropAdded: true,
            cropName: cropChosenName,
            dayNumber: res.day_number || (plantedToday ? 1 : Number(cropAgeDays)),
            acres: Number(acres) || 2,
          }
        });
      } else {
        const msg = res?.detail?.message || res?.detail || res?.message || 'Failed to save crop cycle. Please try again.';
        setModalError(msg);
        setError(msg);
      }
    } catch (err) {
      console.error('Error selecting crop for farm:', err);
      const msg = err.message || 'Failed to connect to farm platform.';
      setModalError(msg);
      setError(msg);
    } finally {
      setSubmittingCrop(false);
    }
  };

  return (
    <div style={{ maxWidth: '860px', margin: '0 auto', padding: '24px 16px', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      {/* HEADER */}
      <div style={{ textAlign: 'center', marginBottom: '28px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', backgroundColor: '#ecfdf5', color: '#065f46', padding: '6px 16px', borderRadius: '20px', fontWeight: '700', fontSize: '0.875rem', marginBottom: '10px' }}>
          <span></span> Agricultural Decision Assistant
        </div>
        <h1 style={{ margin: '0 0 8px', fontSize: '2rem', fontWeight: '800', color: '#0f172a' }}>
          {t.pageTitle}
        </h1>
        <p style={{ margin: 0, fontSize: '1rem', color: '#475569', maxWidth: '600px', marginLeft: 'auto', marginRight: 'auto' }}>
          {t.pageSubtitle}
        </p>
      </div>

      {/* RECOMMENDATION-FIRST DYNAMIC LAND ALLOCATION VIEW */}
      {portfolioResult ? (
        <section data-testid="unified-plan-results" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px', fontSize: '0.88rem', color: '#334155' }}>
            <strong>{t.contextSeason}:</strong> {portfolioResult.season_display} •{' '}
            <strong>{t.contextSoil}:</strong> {soilType} •{' '}
            <strong>{t.contextLand}:</strong> {formatAcres(totalFarmHundredths)} {t.acresLabel} •{' '}
            <strong>Confidence:</strong>{' '}
            <span style={{ textTransform: 'uppercase', fontWeight: '800', color: portfolioResult.completeness?.confidence === 'provisional' ? '#b45309' : '#15803d' }}>
              {portfolioResult.completeness?.confidence}
            </span>
          </div>

          {/* LIVE LAND ALLOCATION SUMMARY + PROGRESS BAR */}
          <div
            data-testid="allocation-summary-card"
            style={{
              background: isOverAllocated ? '#fef2f2' : '#f0fdf4',
              border: `1.5px solid ${isOverAllocated ? '#ef4444' : '#86efac'}`,
              borderRadius: '14px',
              padding: '16px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
              <strong style={{ color: isOverAllocated ? '#991b1b' : '#14532d', fontSize: '1rem' }}>
                {allocUi.summaryTitle}
              </strong>
              {selectedMainCropCodes.length > 0 && (
                <button
                  type="button"
                  data-testid="clear-allocations-btn"
                  onClick={clearAllCropSelections}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    padding: '4px 10px',
                    fontSize: '0.78rem',
                    fontWeight: '700',
                    color: '#475569',
                    cursor: 'pointer',
                  }}
                >
                  {allocUi.clearAll}
                </button>
              )}
            </div>

            {/* Visual progress bar */}
            <div
              style={{
                width: '100%',
                height: '12px',
                background: '#e2e8f0',
                borderRadius: '999px',
                overflow: 'hidden',
                marginBottom: '10px',
              }}
            >
              <div
                style={{
                  width: `${Math.min(100, totalFarmHundredths > 0 ? (totalAllocatedHundredths / totalFarmHundredths) * 100 : 0)}%`,
                  height: '100%',
                  background: isOverAllocated ? '#dc2626' : '#16a34a',
                  transition: 'width 0.2s ease',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.88rem', color: '#0f172a' }}>
              <span data-testid="summary-total-land">
                <strong>{allocUi.total}:</strong> {formatAcres(totalFarmHundredths)} {allocUi.ac}
              </span>
              <span data-testid="summary-allocated-land">
                <strong>{allocUi.allocated}:</strong> {formatAcres(totalAllocatedHundredths)} {allocUi.ac}
              </span>
              <span
                data-testid="summary-remaining-land"
                style={{ color: isOverAllocated ? '#dc2626' : '#15803d', fontWeight: '800' }}
              >
                {isOverAllocated
                  ? `${allocUi.overBy} ${formatAcres(totalAllocatedHundredths - totalFarmHundredths)} ${allocUi.ac}`
                  : `${allocUi.remaining}: ${formatAcres(remainingHundredths)} ${allocUi.ac}`}
              </span>
            </div>

            {selectedMainCropCodes.length > 0 && (
              <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {selectedMainCropCodes.map((code) => {
                  const opt = (portfolioResult.suitable_main_crop_options || []).find((o) => o.crop_code === code);
                  return (
                    <span
                      key={code}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #bbf7d0',
                        borderRadius: '999px',
                        padding: '3px 10px',
                        fontSize: '0.78rem',
                        fontWeight: '700',
                        color: '#166534',
                      }}
                    >
                      {opt?.item_name || code}: {formatAcres(toHundredths(cropAllocations[code]))} ac
                    </span>
                  );
                })}
              </div>
            )}

            {isOverAllocated && (
              <div
                data-testid="over-allocation-error"
                style={{ marginTop: '8px', fontSize: '0.82rem', fontWeight: '700', color: '#b91c1c' }}
              >
                 Total allocated acreage exceeds your available {formatAcres(totalFarmHundredths)} acres. Please reduce an allocation before approving.
              </div>
            )}
          </div>

          {/* RECOMMENDED CROPS — Select any crop(s) and allocate decimal acres */}
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '18px' }}>
            <h2 style={{ margin: '0 0 4px', fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>
              {allocUi.recTitle}
            </h2>
            <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: '#64748b' }}>
              {allocUi.recSub}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {(
                portfolioResult.suitable_main_crop_options?.length > 0
                  ? portfolioResult.suitable_main_crop_options
                  : portfolioResult.main_crop_plan || []
              ).map((item, idx) => {
                const isChosen = Object.prototype.hasOwnProperty.call(cropAllocations, item.crop_code);
                const allocVal = isChosen ? cropAllocations[item.crop_code] : '';
                const maxForThisCrop = fromHundredths(
                  Math.max(0, totalFarmHundredths - (totalAllocatedHundredths - toHundredths(allocVal)))
                );
                return (
                  <div
                    key={`${item.crop_code}-${idx}`}
                    data-testid={`main-crop-item-${item.crop_code}`}
                    style={{
                      background: isChosen ? '#f0fdf4' : '#ffffff',
                      border: `2px solid ${isChosen ? '#16a34a' : '#e2e8f0'}`,
                      borderRadius: '12px',
                      padding: '12px 14px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div>
                        <strong style={{ color: '#14532d', fontSize: '1rem' }}>
                           {item.item_name}
                        </strong>
                        <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: '2px' }}>
                          {item.plot_name || 'Main Plot'} • {allocUi.seasonLbl}: {item.season || portfolioResult.season} • {allocUi.durationLbl}: {item.estimated_duration}
                        </div>
                      </div>

                      {(() => {
                        const isSelectDisabled = !isChosen && remainingHundredths <= 0;
                        return (
                          <button
                            type="button"
                            data-testid={`toggle-crop-${item.crop_code}`}
                            disabled={isSelectDisabled}
                            onClick={() => toggleMainCropOption(item.crop_code)}
                            style={{
                              padding: '6px 14px',
                              borderRadius: '8px',
                              border: `1.5px solid ${isChosen ? '#dc2626' : isSelectDisabled ? '#cbd5e1' : '#16a34a'}`,
                              background: isChosen ? '#fef2f2' : isSelectDisabled ? '#f1f5f9' : '#16a34a',
                              color: isChosen ? '#dc2626' : isSelectDisabled ? '#94a3b8' : '#ffffff',
                              fontWeight: '700',
                              fontSize: '0.82rem',
                              cursor: isSelectDisabled ? 'not-allowed' : 'pointer',
                            }}
                          >
                            {isChosen ? allocUi.removeBtn : isSelectDisabled ? allocUi.noLandLeft : allocUi.selectBtn}
                          </button>
                        );
                      })()}
                    </div>

                    {/* Compact Financial Preview + Expandable Details Toggle */}
                    {(() => {
                      const isExpanded = Boolean(expandedCropCodes[item.crop_code]);
                      const baseArea = Number(item.allocated_area_acres) || Number(acres) || 1;
                      const displayArea = isChosen && toHundredths(allocVal) > 0 ? fromHundredths(toHundredths(allocVal)) : baseArea;
                      const scale = baseArea > 0 ? displayArea / baseArea : 1;
                      const scaledCost = Math.round(Number(item.estimated_cost || 0) * scale);
                      const scaledRevMin = Math.round(Number(item.estimated_gross_revenue_min || 0) * scale);
                      const scaledRevMax = Math.round(Number(item.estimated_gross_revenue_max || 0) * scale);
                      const netMin = scaledRevMin - scaledCost;
                      const netMax = scaledRevMax - scaledCost;
                      const weather = portfolioResult.weather || {};
                      const missingFactors = portfolioResult.completeness?.missing_factors || [];
                      const confidence = (portfolioResult.completeness?.confidence || 'moderate').toUpperCase();
                      const soilLabel = (item.soil_type || soilType || 'Local soil').toString();
                      const soilPretty = soilLabel.charAt(0).toUpperCase() + soilLabel.slice(1).toLowerCase();
                      const waterLabel = (item.water_requirement || 'moderate').replace(/_/g, ' ');

                      // Dynamic risks combining live weather, soil, crop note & market variability
                      const dynamicRisks = [];
                      if (weather.rain_prob_pct != null && Number(weather.rain_prob_pct) >= 50) {
                        dynamicRisks.push(allocUi.riskRainHigh(weather.rain_prob_pct));
                      } else {
                        dynamicRisks.push(allocUi.riskRainGen);
                      }
                      if (soilLabel.toUpperCase().includes('BLACK')) {
                        dynamicRisks.push(allocUi.riskDrain);
                      }
                      if (weather.temperature_c != null && Number(weather.temperature_c) >= 35) {
                        dynamicRisks.push(allocUi.riskHeat(weather.temperature_c));
                      }
                      if (item.risk_note && !isTe && !isHi) {
                        dynamicRisks.push(item.risk_note);
                      }
                      dynamicRisks.push(allocUi.riskMarket);

                      const rowStyle = {
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: '6px 0',
                        borderBottom: '1px solid #e2e8f0',
                        fontSize: '0.8rem',
                      };

                      return (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginTop: '6px' }}>
                            <div style={{ fontSize: '0.82rem', color: '#334155' }}>
                              {allocUi.estCost} ({displayArea} {allocUi.ac}): <strong>₹{scaledCost.toLocaleString()}</strong> •{' '}
                              {allocUi.estNetReturn}:{' '}
                              <strong style={{ color: netMin >= 0 ? '#15803d' : '#b91c1c' }}>
                                ₹{netMin.toLocaleString()} – ₹{netMax.toLocaleString()}
                              </strong>
                            </div>
                            <button
                              type="button"
                              data-testid={`details-toggle-${item.crop_code}`}
                              onClick={() => toggleCropDetails(item.crop_code)}
                              style={{
                                background: 'transparent',
                                border: '1px solid #cbd5e1',
                                borderRadius: '8px',
                                padding: '4px 10px',
                                fontSize: '0.76rem',
                                fontWeight: '700',
                                color: '#334155',
                                cursor: 'pointer',
                              }}
                            >
                              {isExpanded ? allocUi.hideDetails : allocUi.viewDetails}
                            </button>
                          </div>

                          {isExpanded && (
                            <div
                              data-testid={`crop-details-panel-${item.crop_code}`}
                              style={{
                                marginTop: '12px',
                                padding: '14px',
                                borderRadius: '12px',
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                              }}
                            >
                              {/* 1. Why recommended */}
                              <div>
                                <div style={{ fontSize: '0.8rem', fontWeight: '800', color: '#0f172a', marginBottom: '4px' }}>
                                  {allocUi.whyTitle}
                                </div>
                                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.79rem', color: '#334155', lineHeight: 1.5 }}>
                                  <li>{allocUi.whySoil(soilPretty, item.item_name)}</li>
                                  <li>{allocUi.whySeason(item.season || portfolioResult.season)}</li>
                                  <li>{!isTe && !isHi && item.rotation_benefits ? item.rotation_benefits : allocUi.whyDiv}</li>
                                </ul>
                              </div>

                              {/* 2. Growing requirements */}
                              <div>
                                <div style={{ fontSize: '0.8rem', fontWeight: '800', color: '#0f172a', marginBottom: '4px' }}>
                                  {allocUi.reqTitle}
                                </div>
                                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '4px 10px' }}>
                                  <div style={rowStyle}><span style={{ color: '#64748b' }}>{allocUi.soilLbl}</span><strong style={{ color: '#0f172a' }}>{allocUi.soilVal(soilPretty)}</strong></div>
                                  <div style={rowStyle}><span style={{ color: '#64748b' }}>{allocUi.waterLbl}</span><strong style={{ color: '#0f172a', textTransform: 'capitalize' }}>{waterLabel}</strong></div>
                                  <div style={rowStyle}><span style={{ color: '#64748b' }}>{allocUi.seasonLbl}</span><strong style={{ color: '#0f172a' }}>{item.season || portfolioResult.season}</strong></div>
                                  <div style={rowStyle}><span style={{ color: '#64748b' }}>{allocUi.durationLbl}</span><strong style={{ color: '#0f172a' }}>{item.estimated_duration}</strong></div>
                                  <div style={{ ...rowStyle, borderBottom: 'none' }}><span style={{ color: '#64748b' }}>{allocUi.sowingLbl}</span><strong style={{ color: '#0f172a' }}>{allocUi.sowingVal}</strong></div>
                                </div>
                              </div>

                              {/* 3. Financial estimates */}
                              <div>
                                <div style={{ fontSize: '0.8rem', fontWeight: '800', color: '#0f172a', marginBottom: '4px' }}>
                                  {allocUi.finTitle(displayArea)}
                                </div>
                                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '4px 10px' }}>
                                  <div style={rowStyle}><span style={{ color: '#64748b' }}>{allocUi.invLbl}</span><strong style={{ color: '#0f172a' }}>₹{scaledCost.toLocaleString()}</strong></div>
                                  <div style={rowStyle}><span style={{ color: '#64748b' }}>{allocUi.grossLbl}</span><strong style={{ color: '#0f172a' }}>₹{scaledRevMin.toLocaleString()} – ₹{scaledRevMax.toLocaleString()}</strong></div>
                                  <div style={{ ...rowStyle, borderBottom: 'none' }}><span style={{ color: '#64748b' }}>{allocUi.netLbl}</span><strong style={{ color: netMin >= 0 ? '#15803d' : '#b91c1c' }}>₹{netMin.toLocaleString()} – ₹{netMax.toLocaleString()}</strong></div>
                                </div>
                                <div style={{ fontSize: '0.73rem', color: '#64748b', marginTop: '4px' }}>
                                  {allocUi.finNote(displayArea)}
                                </div>
                              </div>

                              {/* 4. Dynamic risks */}
                              <div>
                                <div style={{ fontSize: '0.8rem', fontWeight: '800', color: '#0f172a', marginBottom: '4px' }}>
                                  {allocUi.riskTitle}
                                </div>
                                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.79rem', color: '#334155', lineHeight: 1.5 }}>
                                  {dynamicRisks.map((r, rIdx) => (
                                    <li key={rIdx}>{r}</li>
                                  ))}
                                </ul>
                              </div>

                              {/* 5. Reliability / Confidence */}
                              <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '8px 10px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '2px' }}>
                                  <strong style={{ fontSize: '0.79rem', color: '#92400e' }}>{allocUi.relTitle}</strong>
                                  <span style={{ fontSize: '0.7rem', fontWeight: '800', padding: '2px 7px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' }}>
                                    {allocUi.confBadge(confidence)}
                                  </span>
                                </div>
                                <div style={{ fontSize: '0.76rem', color: '#78350f', lineHeight: 1.4 }}>
                                  {allocUi.relBody(
                                    missingFactors.length > 0
                                      ? missingFactors.slice(0, 3).map((m) => String(m).replace(/_/g, ' ')).join(', ')
                                      : allocUi.missFallback
                                  )}
                                  {item.source_reference ? ` ${allocUi.sourceLbl}: ${item.source_reference}.` : ''}
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    {/* Editable decimal acreage control shown only when selected */}
                    {isChosen && (
                      <div
                        data-testid={`alloc-control-${item.crop_code}`}
                        style={{
                          marginTop: '10px',
                          paddingTop: '10px',
                          borderTop: '1px dashed #86efac',
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '8px',
                        }}
                      >
                        <label
                          htmlFor={`alloc-input-${item.crop_code}`}
                          style={{ fontSize: '0.82rem', fontWeight: '700', color: '#166534' }}
                        >
                          {allocUi.acresToAlloc}
                        </label>
                        <input
                          id={`alloc-input-${item.crop_code}`}
                          data-testid={`alloc-input-${item.crop_code}`}
                          type="number"
                          min="0.25"
                          max={maxForThisCrop}
                          step="0.25"
                          value={allocVal}
                          onChange={(e) => updateCropAllocation(item.crop_code, e.target.value)}
                          style={{
                            width: '90px',
                            padding: '6px 8px',
                            borderRadius: '8px',
                            border: '1.5px solid #16a34a',
                            fontSize: '0.9rem',
                            fontWeight: '700',
                            color: '#0f172a',
                          }}
                        />
                        <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                          {allocUi.maxRem(maxForThisCrop)}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCropAllocation(item.crop_code, String(maxForThisCrop))}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: '1px solid #86efac',
                            background: '#ffffff',
                            color: '#166534',
                            fontSize: '0.74rem',
                            fontWeight: '700',
                            cursor: 'pointer',
                          }}
                        >
                          {allocUi.useRem(maxForThisCrop)}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Optional Additional Opportunities (NEVER mixed with main crops) */}
          {additionalMode !== 'none' && (
            <div
              data-testid="additional-opportunities-section"
              style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '16px', padding: '18px' }}
            >
              <h2 style={{ margin: '0 0 4px', fontSize: '1.1rem', fontWeight: '800', color: '#0f172a' }}>
                {currentLang === 'te'
                  ? 'మీ పొలానికి అదనపు ఆదాయ అవకాశాలు'
                  : currentLang === 'hi'
                  ? 'आपके खेत के लिए अतिरिक्त आय के अवसर'
                  : 'Additional opportunities for your farm'}
              </h2>
              <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: '#64748b' }}>
                {currentLang === 'te'
                  ? 'ఇవి పూర్తిగా ఐచ్ఛికం — నచ్చిన వాటిని జోడించండి లేదా వదిలేయండి.'
                  : currentLang === 'hi'
                  ? 'ये पूरी तरह वैकल्पिक हैं — अपनी पसंद से जोड़ें या छोड़ें।'
                  : 'These are optional and separate from your main crops. Add or ignore each suggestion.'}
              </p>

              {(portfolioResult.additional_opportunities || []).length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: '#64748b', padding: '10px', background: '#f8fafc', borderRadius: '8px' }}>
                  No additional activities matched your current preferences and resources.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {(portfolioResult.additional_opportunities || []).map((opp) => {
                    const isAdded = selectedActivities.includes(opp.enterprise_type);
                    const isIgnored = ignoredActivities.includes(opp.enterprise_type);
                    return (
                      <div
                        key={opp.enterprise_type}
                        data-testid={`opportunity-card-${opp.enterprise_type}`}
                        style={{
                          border: `1.5px solid ${isAdded ? '#16a34a' : '#e2e8f0'}`,
                          background: isIgnored ? '#f8fafc' : isAdded ? '#f0fdf4' : '#ffffff',
                          opacity: isIgnored ? 0.65 : 1,
                          borderRadius: '12px',
                          padding: '12px 14px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                          <strong style={{ color: '#0f172a' }}>{opp.name}</strong>
                          <span style={{ fontSize: '0.72rem', fontWeight: '700', padding: '2px 8px', borderRadius: '999px', background: '#eff6ff', color: '#1d4ed8', textTransform: 'uppercase' }}>
                            Effort: {opp.management_effort} • Optional
                          </span>
                        </div>
                        <p style={{ margin: '0 0 6px', fontSize: '0.82rem', color: '#334155' }}>{opp.why_suitable}</p>
                        <div style={{ fontSize: '0.78rem', color: '#475569', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span><strong>Space:</strong> {opp.required_space}</span>
                          <span>
                            <strong>Est. Investment:</strong>{' '}
                            {opp.estimated_investment ? `₹${Number(opp.estimated_investment).toLocaleString()}` : 'Depends on site setup'}
                          </span>
                          <span><strong>Risk:</strong> {opp.important_risks}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '10px', marginTop: '12px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => toggleAddActivity(opp.enterprise_type)}
                            data-testid={`add-opportunity-${opp.enterprise_type}`}
                            style={{
                              padding: '8px 16px',
                              borderRadius: '10px',
                              border: `1.5px solid ${isAdded ? '#15803d' : '#16a34a'}`,
                              backgroundColor: isAdded ? '#15803d' : '#f0fdf4',
                              color: isAdded ? '#ffffff' : '#15803d',
                              fontWeight: '700',
                              fontSize: '0.84rem',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              transition: 'all 0.15s ease',
                              boxShadow: isAdded ? '0 2px 8px rgba(21, 128, 61, 0.22)' : 'none',
                            }}
                          >
                            {isAdded ? '✓ Added to Plan' : '+ Add Activity'}
                          </button>
                          <button
                            type="button"
                            onClick={() => ignoreActivity(opp.enterprise_type)}
                            data-testid={`ignore-opportunity-${opp.enterprise_type}`}
                            style={{
                              padding: '8px 16px',
                              borderRadius: '10px',
                              border: `1.5px solid ${isIgnored ? '#94a3b8' : '#cbd5e1'}`,
                              backgroundColor: isIgnored ? '#f1f5f9' : '#ffffff',
                              color: isIgnored ? '#64748b' : '#475569',
                              fontWeight: '700',
                              fontSize: '0.84rem',
                              cursor: 'pointer',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            {isIgnored ? 'Ignored' : 'Ignore'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <p style={{ fontSize: '0.76rem', color: '#64748b', margin: 0 }}>{portfolioResult.disclaimer}</p>

          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginTop: '4px' }}>
            {(() => {
              const isApproveDisabled = submittingCrop || selectedMainCropCodes.length === 0 || isOverAllocated || hasInvalidCropAllocation;
              return (
                <button
                  type="button"
                  onClick={handleApproveUnifiedPlan}
                  disabled={isApproveDisabled}
                  data-testid="approve-unified-plan-btn"
                  style={{
                    flex: '1 1 240px',
                    padding: '13px 24px',
                    borderRadius: '12px',
                    border: 'none',
                    backgroundColor: isApproveDisabled ? '#86efac' : '#15803d',
                    color: '#ffffff',
                    fontWeight: '800',
                    fontSize: '0.96rem',
                    cursor: isApproveDisabled ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: isApproveDisabled ? 'none' : '0 4px 12px rgba(21, 128, 61, 0.25)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {submittingCrop ? allocUi.savingBtn : allocUi.approveBtn}
                </button>
              );
            })()}
            <button
              type="button"
              onClick={handleReset}
              data-testid="plan-another-btn"
              style={{
                flex: '0 1 auto',
                padding: '13px 20px',
                borderRadius: '12px',
                border: '1.5px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#334155',
                fontWeight: '700',
                fontSize: '0.92rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
            >
              {t.planAnother}
            </button>
          </div>
        </section>
      ) : (
        <>

      {/* MULTI-FIELD CONTEXT IF PRESENT */}
      {existingFields && existingFields.length > 0 && !result && (
        <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '14px 18px', marginBottom: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.25rem' }}></span>
            <div>
              <div style={{ fontSize: '0.75rem', fontWeight: '800', textTransform: 'uppercase', color: '#166534' }}>
                {t.existingFieldContext}
              </div>
              <div style={{ fontSize: '0.9375rem', fontWeight: '700', color: '#0f172a' }}>
                {existingFields.find(f => f.id === selectedFieldId)?.name || 'Existing Farm Field'} ({acres} Acres, {soilType} Soil)
              </div>
            </div>
          </div>
          {existingFields.length > 1 && (
            <select
              value={selectedFieldId || ''}
              onChange={(e) => {
                const fId = e.target.value;
                setSelectedFieldId(fId);
                const match = existingFields.find(f => f.id === fId);
                if (match) {
                  if (match.area_acres) setAcres(Number(match.area_acres));
                  if (match.soil_type) setSoilType(match.soil_type);
                }
              }}
              style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #86efac', backgroundColor: '#ffffff', fontWeight: '700', fontSize: '0.875rem', color: '#14532d' }}
            >
              {existingFields.map((f, idx) => (
                <option key={f.id || idx} value={f.id}>
                  {f.name || `Field ${idx + 1}`} ({f.area_acres || 2} acres)
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {error && (
        <div style={{ backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '14px 18px', borderRadius: '10px', marginBottom: '20px', fontSize: '0.9375rem', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span></span> {error}
        </div>
      )}

      {/* INPUT FORM (Visible when no result is displayed) */}
      {!result ? (
        <form onSubmit={handleSubmit} style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '28px 24px', boxShadow: '0 4px 12px rgba(0,0,0,0.04)' }}>
          {/* 0. OPTIONAL ADDITIONAL INCOME OPPORTUNITIES */}
          <div style={{ marginBottom: '28px', padding: '16px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '14px' }}>
            <label style={{ display: 'block', fontSize: '0.98rem', fontWeight: '800', color: '#0f172a', marginBottom: '10px', textAlign: 'center' }}>
              {currentLang === 'te'
                ? 'అదనపు ఆదాయ అవకాశాలను కూడా చూడాలనుకుంటున్నారా?'
                : currentLang === 'hi'
                ? 'क्या आप अतिरिक्त आय के अवसर भी देखना चाहते हैं?'
                : 'Would you also like to explore additional income opportunities?'}
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {[
                {
                  id: 'low_management',
                  label:
                    currentLang === 'te'
                      ? 'అవును, తక్కువ నిర్వహణ గల పనులను సూచించండి'
                      : currentLang === 'hi'
                      ? 'हाँ, कम देखभाल वाली उपयुक्त गतिविधियाँ सुझाएं'
                      : 'Yes, suggest suitable low-management activities.',
                },
                {
                  id: 'all_suitable',
                  label:
                    currentLang === 'te'
                      ? 'అన్ని అనువైన అదనపు వ్యవసాయ పనులను చూపండి'
                      : currentLang === 'hi'
                      ? 'सभी उपयुक्त अतिरिक्त कृषि गतिविधियाँ दिखाएं'
                      : 'Show all suitable additional farming activities.',
                },
                {
                  id: 'none',
                  label:
                    currentLang === 'te'
                      ? 'వద్దు, నా ప్రధాన పంటల ప్రణాళిక మాత్రమే కావాలి'
                      : currentLang === 'hi'
                      ? 'नहीं, केवल मेरी मुख्य फसलों की योजना बनाएं'
                      : 'No, plan only my main crops.',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`additional-mode-${opt.id}`}
                  onClick={() => setAdditionalMode(opt.id)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: additionalMode === opt.id ? '2px solid #16a34a' : '1px solid #cbd5e1',
                    backgroundColor: additionalMode === opt.id ? '#f0fdf4' : '#ffffff',
                    color: additionalMode === opt.id ? '#14532d' : '#334155',
                    fontWeight: additionalMode === opt.id ? '700' : '600',
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {additionalMode !== 'none' && (
              <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', fontWeight: '700', color: '#166534', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={hasPond}
                    onChange={(e) => setHasPond(e.target.checked)}
                    data-testid="unified-has-pond-checkbox"
                  />
                  Existing pond / water body available (required for fish farming)
                </label>
                {hasPond && (
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={pondAreaAcres}
                    onChange={(e) => setPondAreaAcres(e.target.value)}
                    aria-label="Pond area in acres"
                    style={{ width: '85px', padding: '4px 8px', borderRadius: '6px', border: '1px solid #86efac' }}
                  />
                )}
              </div>
            )}
          </div>

          {/* 1. LAND AREA SELECTOR */}
          <div style={{ textAlign: 'center', marginBottom: '32px' }}>
            <label style={{ display: 'block', fontSize: '1.0625rem', fontWeight: '700', color: '#1e293b', marginBottom: '16px' }}>
              {t.howMuchLand}
            </label>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '20px', backgroundColor: '#f8fafc', padding: '12px 24px', borderRadius: '16px', border: '2px solid #e2e8f0' }}>
              <button
                type="button"
                data-testid="decrease-acres-btn"
                onClick={() => handleAcreChange(-1)}
                disabled={acres <= 1}
                aria-label="Decrease acres"
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '50%',
                  border: '2px solid #cbd5e1',
                  backgroundColor: acres <= 1 ? '#f1f5f9' : '#ffffff',
                  color: acres <= 1 ? '#94a3b8' : '#0f172a',
                  fontSize: '1.75rem',
                  fontWeight: '700',
                  cursor: acres <= 1 ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.15s ease',
                }}
              >
                −
              </button>

              <div style={{ minWidth: '100px', textAlign: 'center' }}>
                <span data-testid="acres-count" style={{ display: 'block', fontSize: '3rem', fontWeight: '900', color: '#15803d', lineHeight: 1 }}>
                  {acres}
                </span>
                <span style={{ fontSize: '0.9375rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {acres === 1 ? 'Acre' : t.acresLabel}
                </span>
              </div>

              <button
                type="button"
                data-testid="increase-acres-btn"
                onClick={() => handleAcreChange(1)}
                disabled={acres >= 50}
                aria-label="Increase acres"
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '50%',
                  border: '2px solid #cbd5e1',
                  backgroundColor: acres >= 50 ? '#f1f5f9' : '#ffffff',
                  color: acres >= 50 ? '#94a3b8' : '#0f172a',
                  fontSize: '1.75rem',
                  fontWeight: '700',
                  cursor: acres >= 50 ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.15s ease',
                }}
              >
                +
              </button>
            </div>
          </div>

          {/* 2. SOIL TYPE SELECTION CARDS */}
          <div style={{ marginBottom: '32px' }}>
            <label style={{ display: 'block', fontSize: '1.0625rem', fontWeight: '700', color: '#1e293b', marginBottom: '14px', textAlign: 'center' }}>
              {t.soilTypeHeading}
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
              {/* BLACK SOIL CARD */}
              <div
                role="button"
                data-testid="soil-black-btn"
                tabIndex={0}
                onClick={() => setSoilType('BLACK')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSoilType('BLACK'); }}
                style={{
                  border: soilType === 'BLACK' ? '3px solid #047857' : '2px solid #e2e8f0',
                  backgroundColor: soilType === 'BLACK' ? '#f0fdf4' : '#ffffff',
                  borderRadius: '16px',
                  padding: '20px',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  position: 'relative',
                  boxShadow: soilType === 'BLACK' ? '0 8px 16px -4px rgba(4, 120, 87, 0.15)' : 'none',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '1.5rem' }}></span>
                  {soilType === 'BLACK' && (
                    <span style={{ backgroundColor: '#047857', color: '#ffffff', borderRadius: '50%', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8125rem', fontWeight: '800' }}>
                      ✓
                    </span>
                  )}
                </div>
                <div style={{ fontWeight: '800', fontSize: '1.1875rem', color: '#1e293b', marginBottom: '4px' }}>
                  {t.blackSoilTitle}
                </div>
                <div style={{ fontSize: '0.8125rem', color: '#475569', lineHeight: 1.4 }}>
                  {t.blackSoilSubtitle}
                </div>
              </div>

              {/* RED SOIL CARD */}
              <div
                role="button"
                data-testid="soil-red-btn"
                tabIndex={0}
                onClick={() => setSoilType('RED')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSoilType('RED'); }}
                style={{
                  border: soilType === 'RED' ? '3px solid #b91c1c' : '2px solid #e2e8f0',
                  backgroundColor: soilType === 'RED' ? '#fef2f2' : '#ffffff',
                  borderRadius: '16px',
                  padding: '20px',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  position: 'relative',
                  boxShadow: soilType === 'RED' ? '0 8px 16px -4px rgba(185, 28, 28, 0.15)' : 'none',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '1.5rem' }}></span>
                  {soilType === 'RED' && (
                    <span style={{ backgroundColor: '#b91c1c', color: '#ffffff', borderRadius: '50%', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8125rem', fontWeight: '800' }}>
                      ✓
                    </span>
                  )}
                </div>
                <div style={{ fontWeight: '800', fontSize: '1.1875rem', color: '#1e293b', marginBottom: '4px' }}>
                  {t.redSoilTitle}
                </div>
                <div style={{ fontSize: '0.8125rem', color: '#475569', lineHeight: 1.4 }}>
                  {t.redSoilSubtitle}
                </div>
              </div>
            </div>
          </div>

          {/* 3. LOCATION INFORMATION */}
          <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 18px', marginBottom: '28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '1.5rem' }}></span>
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#64748b' }}>
                  {t.locationHeading}
                </div>
                <div style={{ fontSize: '0.9375rem', fontWeight: '700', color: '#0f172a' }}>
                  {locLoading ? t.locatingText : (location?.label || t.locationDetected)}
                </div>
                {locError && (
                  <div style={{ fontSize: '0.75rem', color: '#ea580c', marginTop: '2px' }}>
                    {locError}
                  </div>
                )}
              </div>
            </div>

            {locError && (
              <button
                type="button"
                onClick={detectLocation}
                style={{ fontSize: '0.75rem', padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', cursor: 'pointer', fontWeight: '600' }}
              >
                 {t.retryLocation}
              </button>
            )}
          </div>

          {/* 4. SUBMIT BUTTON */}
          <button
            type="submit"
            data-testid="submit-crop-planning"
            disabled={loading || locLoading}
            style={{
              width: '100%',
              padding: '16px 24px',
              backgroundColor: '#15803d',
              color: '#ffffff',
              border: 'none',
              borderRadius: '12px',
              fontSize: '1.125rem',
              fontWeight: '800',
              cursor: (loading || locLoading) ? 'not-allowed' : 'pointer',
              opacity: (loading || locLoading) ? 0.7 : 1,
              boxShadow: '0 4px 14px rgba(21, 128, 61, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              transition: 'background-color 0.15s ease',
            }}
          >
            {loading ? (
              <>
                <span style={{ animation: 'spin 1s linear infinite' }}>⏳</span>
                {t.btnLoading}
              </>
            ) : (
              t.btnGetSuggestions
            )}
          </button>
        </form>
      ) : (
        /* RESULTS VIEW */
        <div>
          {/* CONTEXT SUMMARY CARD */}
          <div className="plan-results-summary-card">
            <div className="plan-summary-pills-row">
              <div className="plan-summary-pill">
                <span className="plan-summary-pill-label"> {t.contextLocation}</span>
                <span className="plan-summary-pill-value">
                  {result.summary?.location_label || result.input?.location}
                </span>
              </div>

              <div className="plan-summary-pill">
                <span className="plan-summary-pill-label"> {t.contextSeason}</span>
                <span className="plan-summary-pill-value" style={{ color: '#047857' }}>
                  {result.summary?.season_label}
                </span>
              </div>

              <div className="plan-summary-pill">
                <span className="plan-summary-pill-label"> {t.contextSoil}</span>
                <span className="plan-summary-pill-value">
                  {result.summary?.soil_label}
                </span>
              </div>

              <div className="plan-summary-pill">
                <span className="plan-summary-pill-label"> {t.contextLand}</span>
                <span className="plan-summary-pill-value" style={{ color: '#15803d' }}>
                  {result.summary?.land_label}
                </span>
              </div>
            </div>

            <p className="plan-summary-intro">
              {result.summary?.intro_text}
            </p>
          </div>

          {/* RECOMMENDED CROPS HEADING */}
          <h2 style={{ fontSize: '1.35rem', fontWeight: '800', color: '#0f172a', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span></span> {t.resultsHeading}
          </h2>

          {/* RECOMMENDED CROPS - MINIMAL & EXPANDABLE LIST */}
          <div className="plan-recommendations-list">
            {result.recommendations?.map((rec, index) => {
              const isExpanded = expandedIndex === index;

              return (
                <div
                  key={index}
                  className={`plan-crop-card-minimal ${isExpanded ? 'is-expanded' : ''}`}
                >
                  {/* Minimal Summary Row */}
                  <div
                    className="plan-crop-summary-row"
                    onClick={() => setExpandedIndex(isExpanded ? null : index)}
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpandedIndex(isExpanded ? null : index);
                      }
                    }}
                  >
                    <div className="plan-crop-summary-content">
                      <div className="plan-crop-header-row">
                        <span className="plan-crop-rank-badge">
                          {index + 1}
                        </span>
                        <h3 className="plan-crop-name">
                          {rec.crop_name}
                        </h3>
                        <span className="plan-crop-duration-badge">
                          ⏳ {rec.estimated_duration}
                        </span>
                        {rec.estimated_return_per_acre_min && (
                          <span className="plan-crop-return-chip">
                             Est. ₹{rec.estimated_return_per_acre_min?.toLocaleString('en-IN')} – ₹{rec.estimated_return_per_acre_max?.toLocaleString('en-IN')} / acre
                          </span>
                        )}
                      </div>

                      <p className="plan-crop-teaser">
                        <strong style={{ color: '#0f172a' }}>{t.whySuitable} </strong>
                        {rec.reason}
                      </p>

                      <div className="plan-crop-action-footer">
                        <span className="plan-crop-expand-toggle">
                          {isExpanded ? '▴ Hide details' : '▾ Click to view full breakdown & care tips'}
                        </span>
                        <button
                          type="button"
                          className="btn-select-crop-inline"
                          data-testid={`continue-crop-${index}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectCrop(rec);
                          }}
                        >
                           {t.continueWithCrop}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Detail Tray */}
                  {isExpanded && (
                    <div className="plan-crop-expanded-tray">
                      {/* Detailed Reason Box */}
                      <div className="plan-crop-reason-box">
                        <strong style={{ display: 'block', marginBottom: '4px', color: '#1e40af' }}>
                           {t.whySuitable}
                        </strong>
                        {rec.reason}
                      </div>

                      {/* Financial Breakdown Grid */}
                      <div className="plan-finance-grid">
                        {/* Investment Box */}
                        <div className="plan-finance-box investment">
                          <div className="plan-finance-box-header">
                            <span className="plan-finance-box-title">
                               {t.investmentHeading}
                            </span>
                            <span style={{ fontSize: '0.6875rem', fontWeight: '700', padding: '2px 6px', borderRadius: '4px', backgroundColor: '#ffedd5', color: '#c2410c' }}>
                              {t.estimatedTag}
                            </span>
                          </div>

                          <div className="plan-finance-rate" style={{ color: '#431407' }}>
                            {t.perAcre}: <strong>₹{rec.estimated_investment_per_acre?.toLocaleString('en-IN')}</strong>
                          </div>

                          <div className="plan-finance-total">
                            {t.forYourLand} {acres} {t.acresLabel}: ₹{rec.estimated_total_investment?.toLocaleString('en-IN')}
                          </div>
                        </div>

                        {/* Return Box */}
                        <div className="plan-finance-box revenue">
                          <div className="plan-finance-box-header">
                            <span className="plan-finance-box-title">
                               {t.returnHeading}
                            </span>
                            <span style={{ fontSize: '0.6875rem', fontWeight: '700', padding: '2px 6px', borderRadius: '4px', backgroundColor: '#dcfce7', color: '#15803d' }}>
                              {t.estimatedTag}
                            </span>
                          </div>

                          <div className="plan-finance-rate" style={{ color: '#14532d' }}>
                            {t.perAcre}: <strong>₹{rec.estimated_return_per_acre_min?.toLocaleString('en-IN')} – ₹{rec.estimated_return_per_acre_max?.toLocaleString('en-IN')}</strong>
                          </div>

                          <div className="plan-finance-total">
                            {t.forYourLand} {acres} {t.acresLabel}: ₹{rec.estimated_total_return_min?.toLocaleString('en-IN')} – ₹{rec.estimated_total_return_max?.toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>

                      {/* Key Risk / Precaution */}
                      {rec.risk_note && (
                        <div className="plan-risk-box">
                          <strong style={{ color: '#b45309' }}> {t.keyRiskLabel} </strong>
                          {rec.risk_note}
                        </div>
                      )}

                      {/* Expanded CTA Bar */}
                      <div className="plan-expanded-cta-bar">
                        <button
                          type="button"
                          className="btn-proceed-crop-large"
                          onClick={() => handleSelectCrop(rec)}
                        >
                          <span></span> {t.continueWithCrop} {rec.crop_name}
                        </button>
                        <button
                          type="button"
                          className="btn-collapse-crop-tray"
                          onClick={() => setExpandedIndex(null)}
                        >
                          ⌃ Collapse
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* GOVERNMENT SCHEMES & SUPPORT SECTION */}
          <div className="plan-schemes-card">
            <h3 style={{ margin: '0 0 8px', fontSize: '1.1875rem', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span></span> {t.govSupportTitle}
            </h3>

            {result.has_government_support && result.government_support?.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '12px' }}>
                {result.government_support.map((sch, i) => (
                  <div key={i} className="plan-scheme-item">
                    <div style={{ fontWeight: '800', fontSize: '0.98rem', color: '#1e40af', marginBottom: '6px' }}>
                       {sch.name}
                    </div>
                    <div style={{ fontSize: '0.825rem', color: '#334155', marginBottom: '4px' }}>
                      <strong>{t.whatSupports}</strong> {sch.what_it_supports}
                    </div>
                    <div style={{ fontSize: '0.825rem', color: '#0369a1', marginBottom: '4px', fontWeight: '600' }}>
                       {sch.relevance}
                    </div>
                    <div style={{ fontSize: '0.825rem', color: '#475569', marginBottom: '4px' }}>
                      <strong>{t.howToApply}</strong> {sch.how_to_apply}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                      <strong>{t.sourceLabel}</strong> {sch.source}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px', color: '#64748b', fontSize: '0.875rem', marginTop: '10px' }}>
                ℹ {result.government_support_unavailable_message || 'Government support information is currently unavailable for this recommendation.'}
              </div>
            )}

            <div style={{ marginTop: '14px', fontSize: '0.75rem', color: '#64748b', fontStyle: 'italic', borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
              {t.govNotice}
            </div>
          </div>

          {/* DISCLAIMER BOX */}
          <div style={{ backgroundColor: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '14px 18px', marginBottom: '28px', fontSize: '0.8rem', color: '#64748b', lineHeight: 1.5 }}>
            <strong> Disclaimer:</strong> {result.disclaimer}
          </div>

          {/* RESET BUTTON */}
          <div style={{ textAlign: 'center', marginBottom: '40px' }}>
            <button
              type="button"
              data-testid="plan-another-btn"
              onClick={handleReset}
              style={{
                padding: '12px 28px',
                borderRadius: '10px',
                border: '1.5px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontWeight: '700',
                fontSize: '0.925rem',
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
                transition: 'all 0.15s ease',
              }}
            >
              {t.planAnother}
            </button>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL / BOTTOM SHEET */}
      {selectedCropConfirm && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px',
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '20px',
            maxWidth: '520px',
            width: '100%',
            padding: '28px',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)',
            animation: 'fadeIn 0.2s ease',
          }}>
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: '#dcfce7', color: '#15803d', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.75rem', margin: '0 auto 12px' }}>
                
              </div>
              <h3 style={{ margin: '0 0 6px', fontSize: '1.375rem', fontWeight: '900', color: '#0f172a' }}>
                {t.confirmTitle} {selectedCropConfirm.crop_name}
              </h3>
              <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
                {t.confirmSubtitle}
              </p>
            </div>

            {/* Farm Context Snapshot */}
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px', marginBottom: '20px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '700', textTransform: 'uppercase', display: 'block' }}>
                   {t.contextLand}
                </span>
                <strong style={{ fontSize: '0.9375rem', color: '#0f172a' }}>{acres} {t.acresLabel}</strong>
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '700', textTransform: 'uppercase', display: 'block' }}>
                   {t.contextSoil}
                </span>
                <strong style={{ fontSize: '0.9375rem', color: '#0f172a' }}>{soilType === 'BLACK' ? t.blackSoilTitle : t.redSoilTitle}</strong>
              </div>
            </div>

            {/* DID YOU PLANT TODAY? */}
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '0.9375rem', fontWeight: '800', color: '#1e293b', marginBottom: '10px' }}>
                {t.didYouPlantToday}
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
                <button
                  type="button"
                  data-testid="planted-today-yes"
                  onClick={() => setPlantedToday(true)}
                  style={{
                    padding: '12px',
                    borderRadius: '10px',
                    border: plantedToday ? '2px solid #15803d' : '1px solid #cbd5e1',
                    backgroundColor: plantedToday ? '#f0fdf4' : '#ffffff',
                    color: plantedToday ? '#15803d' : '#475569',
                    fontWeight: '800',
                    fontSize: '0.8125rem',
                    cursor: 'pointer',
                    textAlign: 'center',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {t.yesStartedToday}
                </button>

                <button
                  type="button"
                  data-testid="planted-today-no"
                  onClick={() => setPlantedToday(false)}
                  style={{
                    padding: '12px',
                    borderRadius: '10px',
                    border: !plantedToday ? '2px solid #ea580c' : '1px solid #cbd5e1',
                    backgroundColor: !plantedToday ? '#fff7ed' : '#ffffff',
                    color: !plantedToday ? '#ea580c' : '#475569',
                    fontWeight: '800',
                    fontSize: '0.8125rem',
                    cursor: 'pointer',
                    textAlign: 'center',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {t.noPlantedEarlier}
                </button>
              </div>

              {/* SOWING AGE STEPPER IF PLANTED EARLIER */}
              {!plantedToday && (
                <div style={{ backgroundColor: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '12px', padding: '14px', marginTop: '10px' }}>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', color: '#9a3412', marginBottom: '8px' }}>
                    {t.whenPlanted}
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <button
                      type="button"
                      onClick={() => setCropAgeDays(prev => Math.max(1, prev - 5))}
                      style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid #fdba74', backgroundColor: '#ffffff', fontWeight: '800', cursor: 'pointer' }}
                    >
                      -5
                    </button>
                    <button
                      type="button"
                      onClick={() => setCropAgeDays(prev => Math.max(1, prev - 1))}
                      style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid #fdba74', backgroundColor: '#ffffff', fontWeight: '800', cursor: 'pointer' }}
                    >
                      -1
                    </button>
                    <div style={{ flex: 1, textAlign: 'center', fontWeight: '900', fontSize: '1.25rem', color: '#c2410c' }}>
                      {cropAgeDays} {t.daysAgo}
                    </div>
                    <button
                      type="button"
                      onClick={() => setCropAgeDays(prev => Math.min(180, prev + 1))}
                      style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid #fdba74', backgroundColor: '#ffffff', fontWeight: '800', cursor: 'pointer' }}
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      onClick={() => setCropAgeDays(prev => Math.min(180, prev + 5))}
                      style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid #fdba74', backgroundColor: '#ffffff', fontWeight: '800', cursor: 'pointer' }}
                    >
                      +5
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* ERROR ALERT IN MODAL IF ANY */}
            {modalError && (
              <div style={{ backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '12px 16px', borderRadius: '10px', marginBottom: '16px', fontSize: '0.875rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span></span> {modalError}
              </div>
            )}

            {/* ACTION BUTTONS */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                data-testid="confirm-add-crop-btn"
                onClick={handleConfirmCropSelection}
                disabled={submittingCrop}
                style={{
                  width: '100%',
                  padding: '14px',
                  backgroundColor: '#15803d',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '12px',
                  fontWeight: '800',
                  fontSize: '1rem',
                  cursor: submittingCrop ? 'not-allowed' : 'pointer',
                  boxShadow: '0 4px 12px rgba(21, 128, 61, 0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                {submittingCrop ? t.submittingText : t.confirmAddBtn}
              </button>

              <button
                type="button"
                onClick={() => setSelectedCropConfirm(null)}
                disabled={submittingCrop}
                style={{
                  width: '100%',
                  padding: '12px',
                  backgroundColor: 'transparent',
                  color: '#64748b',
                  border: '1px solid #cbd5e1',
                  borderRadius: '12px',
                  fontWeight: '700',
                  fontSize: '0.875rem',
                  cursor: 'pointer',
                }}
              >
                {t.changeCropBtn}
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
