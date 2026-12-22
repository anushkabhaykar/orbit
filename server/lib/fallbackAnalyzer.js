import crypto from 'node:crypto';
import {
  CORE_DIMENSIONS,
  ChannelSchema,
  AnalysisResultSchema,
} from './schemas.js';
import {
  normalizeTextInput,
  detectVagueTerms,
  enforceEvidenceVerification,
  computeReadinessScore,
} from './evidence.js';

/**
 * Additional ambiguous-phrase rules augmenting M4's VAGUE_TERM_CATALOG
 * for product analogies ("like Uber") and unbounded tails ("and more").
 */
const EXTRA_VAGUE_PATTERNS = [
  {
    term: 'Like [Reference]',
    pattern:
      /\b(?:kinda\s+|sort\s+of\s+|just\s+)?like\s+(?:[Uu]ber|[Aa]irbnb|[Aa]mazon|[Ss]hopify|[Nn]etflix|[Ii]nstagram|[Ww]hats[Aa]pp|[Nn]otion|[Ll]inear|[Ss]potify|[Zz]omato|[Ss]wiggy|[Ff]lipkart|[A-Z][a-zA-Z0-9]{2,})\b/g,
    riskLevel: 'HIGH',
    explanation:
      'Referencing another product ("like X") is ambiguous and leaves unclear which exact workflows, scale, and UX elements are in scope.',
    suggestedClarification:
      'List the exact 3–5 core workflows from that reference app required for your MVP.',
    dimensionKey: 'requiredFeatures',
  },
  {
    term: 'And more',
    pattern: /\band\s+more\b/gi,
    riskLevel: 'HIGH',
    explanation:
      '"And more" leaves functional scope open-ended and creates high risk of unpriced scope creep.',
    suggestedClarification:
      'Ask the client to replace "and more" with an exhaustive list of required capabilities.',
    dimensionKey: 'requiredFeatures',
  },
];

/**
 * Feature detection catalog covering core web and mobile capabilities.
 */
const FEATURE_CATALOG = [
  {
    label: 'Authentication & Login',
    pattern:
      /\b(auth(?:entication)?|login|log\s*in|sign[\s-]?up|sign[\s-]?in|oauth|google\s+login|sso|otp|2fa|user\s+accounts?)\b/i,
  },
  {
    label: 'Payments & Checkout',
    pattern:
      /\b(payments?|checkout|stripe|razorpay|paypal|upi|billing|subscriptions?|invoic(?:e|ing)|pay\s+via)\b/i,
  },
  {
    label: 'Admin Dashboard',
    pattern:
      /\b(admin\s+(?:dashboard|panel|portal)|cms|back[\s-]?office|manage\s+(?:menu|orders|users|products)|dashboard)\b/i,
  },
  {
    label: 'Search & Filtering',
    pattern: /\b(search(?:\s*(?:&|and)\s*filters?)?|filter(?:s|ing)?|sorting|facets?)\b/i,
  },
  {
    label: 'Shopping Cart & Coupons',
    pattern:
      /\b(shopping\s+cart|add\s+(?:items?\s+)?to\s+cart|\bcart\b|wishlist|discount\s+coupons?|promo\s+codes?)\b/i,
  },
  {
    label: 'Booking & Scheduling',
    pattern:
      /\b(table\s+booking|booking|appointments?|scheduling|reservations?|calendar\s+slots?|time\s+slots?)\b/i,
  },
  {
    label: 'Notifications & Alerts',
    pattern:
      /\b(notifications?|order\s+alerts?|whatsapp\s+(?:order\s+)?alerts?|email\s+alerts?|push\s+notifications?|sms\s+alerts?)\b/i,
  },
  {
    label: 'Contact & Lead Forms',
    pattern:
      /\b(contact\s+form|lead\s+form|inquiry\s+form|newsletter(?:\s+signup)?|signup\s+form|feedback\s+form)\b/i,
  },
  {
    label: 'Analytics & Reports',
    pattern:
      /\b(analytics|reports?|reporting|metrics|charts?|csv\s*(?:\/|and)?\s*pdf\s+export|export\s+(?:csv|pdf|data))\b/i,
  },
  {
    label: 'Roles & Permissions',
    pattern:
      /\b(roles?\s*(?:&|and)\s*permissions?|team\s+roles?|user\s+roles?|rbac|access\s+control|permissions?)\b/i,
  },
  {
    label: 'Product Listings & Menu Catalog',
    pattern:
      /\b(product\s+listings?|product\s+catalog|catalog|browse\s+the\s+menu|online\s+menu|\bmenu\b)\b/i,
  },
  {
    label: 'AI Chatbot',
    pattern: /\b(ai\s+chat[\s-]?bot|chat[\s-]?bot|ai\s+assistant|virtual\s+assistant|live\s+chat)\b/i,
  },
  {
    label: 'Dark Mode',
    pattern: /\b(dark\s+mode|dark\s+theme|theme\s+switcher|light\/dark)\b/i,
  },
  {
    label: 'Responsive Design',
    pattern:
      /\b(responsive(?:\s+design)?|mobile[\s-]?friendly|mobile[\s-]?responsive|mobile\s+and\s+desktop)\b/i,
  },
  {
    label: 'Third-Party Integrations',
    pattern:
      /\b(integrations?|third[\s-]?party\s+api|webhooks?|zapier|crm\s+sync|google\s+maps|whatsapp\s+api|rest\s+api)\b/i,
  },
];

const PROJECT_TYPES = [
  {
    type: 'Food Ordering & Restaurant Platform',
    pattern:
      /\b(?:food\s+ordering|online\s+ordering|table\s+booking|menu\s+prices)\b|(?:restaurant|cafe|bakery).*\b(?:order|menu|booking|delivery)\b/i,
    defaultTitle: 'Restaurant Website & Ordering System',
  },
  {
    type: 'Restaurant & Hospitality Website',
    pattern: /\b(restaurant|cafe|bakery|bistro|hospitality)\b/i,
    defaultTitle: 'Restaurant Website',
  },
  {
    type: 'E-Commerce Storefront',
    pattern:
      /\b(e[\s-]?commerce|online\s+store|storefront|shopify|woocommerce|shopping\s+cart|product\s+catalog|checkout)\b/i,
    defaultTitle: 'E-Commerce Storefront',
  },
  {
    type: 'Mobile Application',
    pattern:
      /\b(mobile\s+app(?:lication)?|ios\s+app|android\s+app|react\s+native|flutter|ios\s*(?:\/|and)\s*android\s+app)\b/i,
    defaultTitle: 'Mobile Application Build',
  },
  {
    type: 'SaaS & Analytics Dashboard',
    pattern: /\b(saas|analytics\s+dashboard|admin\s+dashboard|crm|erp|b2b\s+platform|portal)\b/i,
    defaultTitle: 'SaaS Dashboard & Web Platform',
  },
  {
    type: 'Marketplace / On-Demand Platform',
    pattern: /\b(marketplace|multi[\s-]?vendor|on[\s-]?demand|ride[\s-]?sharing|like\s+uber|delivery\s+app)\b/i,
    defaultTitle: 'On-Demand Marketplace Platform',
  },
  {
    type: 'Booking & Scheduling Platform',
    pattern: /\b(booking\s+(?:system|platform|site)|appointment|clinic|salon|hotel\s+reservation)\b/i,
    defaultTitle: 'Booking & Scheduling Platform',
  },
  {
    type: 'Consulting / Business Website',
    pattern: /\b(consulting|studio|agency|portfolio|company\s+website|business\s+website|landing\s+page|website)\b/i,
    defaultTitle: 'Business Website',
  },
];

/**
 * Extract an exact verbatim substring from originalText around a regex match,
 * expanding to sentence/clause boundaries so M4's verifyVerbatimQuote() succeeds.
 *
 * @param {string} originalText
 * @param {RegExp} regex
 * @param {number} [maxLen=220]
 * @returns {string}
 */
export function extractExactSlice(originalText, regex, maxLen = 220) {
  if (typeof originalText !== 'string' || !originalText.trim()) return '';
  const safeRegex = new RegExp(regex.source, regex.flags.replace(/g/g, ''));
  const match = safeRegex.exec(originalText);
  if (!match) return '';

  const startIdx = match.index;
  const endIdx = startIdx + match[0].length;

  let left = startIdx;
  while (left > 0 && !/[\n.!?;]/.test(originalText[left - 1])) {
    left -= 1;
  }
  while (left < startIdx && /\s/.test(originalText[left])) {
    left += 1;
  }

  let right = endIdx;
  while (right < originalText.length && !/[\n.!?;]/.test(originalText[right])) {
    right += 1;
  }
  while (right > endIdx && /\s/.test(originalText[right - 1])) {
    right -= 1;
  }

  let slice = originalText.slice(left, right).trim();
  if (slice.length > maxLen) {
    // Keep a verbatim substring window centered around the matched token
    const winStart = Math.max(0, startIdx - 40);
    const winEnd = Math.min(originalText.length, endIdx + 80);
    slice = originalText.slice(winStart, winEnd).trim();
  }
  return slice.length >= 2 ? slice : match[0].trim();
}

/**
 * Combine M4's detectVagueTerms() with extra M3 ambiguity patterns and deduplicate.
 */
function detectCombinedVagueTerms(originalText) {
  const baseTerms = detectVagueTerms(originalText);
  const seen = new Set(baseTerms.map((t) => t.term.toLowerCase()));
  const combined = [...baseTerms];

  if (typeof originalText === 'string' && originalText.trim().length > 0) {
    for (const entry of EXTRA_VAGUE_PATTERNS) {
      const regex = new RegExp(entry.pattern.source, entry.pattern.flags);
      const matches = originalText.match(regex);
      if (matches && matches.length > 0) {
        const key = `${entry.term.toLowerCase()}:${matches[0].toLowerCase()}`;
        if (!seen.has(entry.term.toLowerCase()) && !seen.has(key)) {
          seen.add(entry.term.toLowerCase());
          combined.push({
            term: entry.term === 'Like [Reference]' ? `"${matches[0]}"` : entry.term,
            matchedText: matches[0],
            riskLevel: entry.riskLevel,
            explanation: entry.explanation,
            suggestedClarification: entry.suggestedClarification,
            occurrences: matches.length,
            dimensionKey: entry.dimensionKey,
          });
        }
      }
    }
  }

  const riskOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  combined.sort((a, b) => (riskOrder[a.riskLevel] ?? 2) - (riskOrder[b.riskLevel] ?? 2));
  return combined;
}

/**
 * Identify project type, generate a meaningful title from hint or request cues,
 * and detect target audience when explicitly stated.
 */
function detectProjectContext(originalText, projectHint) {
  const hint = typeof projectHint === 'string' ? projectHint.trim() : '';
  const text = typeof originalText === 'string' ? originalText.trim() : '';

  let projectType = 'Custom Software Project';
  let fallbackTitle = 'Client Project Brief';

  for (const entry of PROJECT_TYPES) {
    if (entry.pattern.test(text) || (hint && entry.pattern.test(hint))) {
      projectType = entry.type;
      fallbackTitle = entry.defaultTitle;
      break;
    }
  }

  const subjectMatch = text.match(/^Subject:\s*(.+)$/im);
  const subjectTitle = subjectMatch ? subjectMatch[1].trim().slice(0, 90) : '';
  const forMatch = text.match(
    /\bfor\s+(?:our|my|the|a)\s+([A-Za-z0-9][A-Za-z0-9\s&-]{2,36}?)(?=[.,;\n]|$|\s+(?:with|by|that|which|in|within|quickly|asap|and)\b)/i
  );
  const domainMatch = text.match(/\b([a-z0-9-]+\.(?:com|io|in|co|org|net|app|dev))\b/i);

  let title = hint;
  if (!title && subjectTitle && subjectTitle.length >= 4) {
    title = subjectTitle;
  } else if (!title && domainMatch) {
    title = `${domainMatch[1]} — ${fallbackTitle}`;
  } else if (!title && forMatch) {
    const entity = forMatch[1].trim().replace(/\s+/g, ' ');
    const prettyEntity = entity.replace(/\b\w/g, (c) => c.toUpperCase());
    if (projectType.includes('Mobile')) {
      title = `${prettyEntity} Mobile App`;
    } else if (projectType.includes('E-Commerce')) {
      title = `${prettyEntity} Online Store`;
    } else {
      title = `${prettyEntity} Website`;
    }
  } else if (!title) {
    title = fallbackTitle;
  }

  let targetAudience = 'To Be Confirmed';
  const audienceMatch = text.match(
    /\b(customers|shoppers|diners|patients|students|b2b\s+teams?|small\s+businesses|enterprise\s+clients|freelancers|end\s+users|tourists|guests)\b/i
  );
  if (audienceMatch) {
    targetAudience = audienceMatch[0].trim();
  }

  return { projectType, title, targetAudience };
}

/**
 * Detect currency and numeric budget ranges across INR, USD, EUR, GBP,
 * supporting thousands, lakhs, millions, and ranges without fabricating values.
 */
function detectBudget(originalText) {
  if (!originalText || !originalText.trim()) {
    return { status: 'MISSING', summary: 'To Be Confirmed', budgetSummary: 'To Be Confirmed', evidence: '' };
  }

  const symbolRegex =
    /(?:around|approx(?:imately)?|about|up\s+to|budget(?:\s+is)?(?:\s*:)?|approved\s+budget(?:\s*:)?|max(?:imum)?|between)?\s*[₹$€£]\s?\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)?(?:\s*(?:-|–|—|to|and)\s*[₹$€£]?\s?\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)?)?/i;

  const codeBeforeRegex =
    /\b(?:INR|USD|EUR|GBP|Rs\.?)\s*\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)?(?:\s*(?:-|–|—|to)\s*(?:INR|USD|EUR|GBP|Rs\.?)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)?)?/i;

  const codeAfterRegex =
    /\b\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)?(?:\s*(?:-|–|—|to)\s*\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)?)?\s*(?:INR|USD|EUR|GBP|rupees|dollars|euros|pounds)\b/i;

  const budgetNumericRegex =
    /(?:\bbudget(?:\s+(?:is|of|around|approx|range))?\s*:?\s*(?:around|about|up\s+to)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)(?:\s*(?:-|–|—|to)\s*\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)?)?|\b\d[\d,]*(?:\.\d+)?\s*(?:k|K|M|lakh|lakhs|lac|crore|thousand|million)\s+(?:budget|cap|limit)\b)/i;

  const matchedRegex =
    symbolRegex.test(originalText)
      ? symbolRegex
      : codeBeforeRegex.test(originalText)
      ? codeBeforeRegex
      : codeAfterRegex.test(originalText)
      ? codeAfterRegex
      : budgetNumericRegex.test(originalText)
      ? budgetNumericRegex
      : null;

  if (matchedRegex) {
    const rawMatch = originalText.match(matchedRegex)?.[0]?.trim() || '';
    const evidence = extractExactSlice(originalText, matchedRegex);
    return {
      status: 'CONFIRMED',
      summary: `Explicit budget figure provided: ${rawMatch}.`,
      budgetSummary: rawMatch,
      evidence,
    };
  }

  const vagueBudgetRegex =
    /\b(affordable|cheap|low[\s-]?cost|budget[\s-]?friendly|tight\s+budget|reasonable\s+price|what\s+it\s+costs|how\s+much\s+will\s+it\s+cost|quote\s+us|pricing\s+estimate|budget)\b/i;
  if (vagueBudgetRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Budget sensitivity or pricing inquiry mentioned without a numeric budget range.',
      budgetSummary: 'To Be Confirmed',
      evidence: extractExactSlice(originalText, vagueBudgetRegex),
      clarificationNeeded: 'Request an approved budget bracket or maximum investment cap.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'No budget, currency, or pricing constraint stated in the request.',
    budgetSummary: 'To Be Confirmed',
    evidence: '',
  };
}

/**
 * Detect concrete dates/durations vs. vague urgency ("ASAP", "quickly").
 */
function detectDeadline(originalText) {
  if (!originalText || !originalText.trim()) {
    return {
      status: 'MISSING',
      summary: 'To Be Confirmed',
      timelineSummary: 'To Be Confirmed',
      evidence: '',
    };
  }

  const monthNames =
    '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

  const calendarDateRegex = new RegExp(
    `\\b(?:${monthNames}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*20\\d{2})?|\\d{1,2}(?:st|nd|rd|th)?\\s+${monthNames}(?:,?\\s*20\\d{2})?|${monthNames}\\s+20\\d{2}|20\\d{2}-\\d{2}-\\d{2}|\\d{1,2}[/-]\\d{1,2}[/-]20\\d{2})\\b`,
    'i'
  );

  const durationRegex =
    /\b(?:within\s+|in\s+|by\s+)?(?:\d+(?:\s*(?:-|–|to)\s*\d+)?\s+(?:days?|weeks?|months?)|end\s+of\s+(?:the\s+)?(?:month|week|quarter|year|Q[1-4])|next\s+(?:week|month|Monday|Tuesday|Wednesday|Thursday|Friday))\b/i;

  const concreteRegex = calendarDateRegex.test(originalText)
    ? calendarDateRegex
    : durationRegex.test(originalText)
    ? durationRegex
    : null;

  if (concreteRegex) {
    const rawMatch = originalText.match(concreteRegex)?.[0]?.trim() || '';
    return {
      status: 'CONFIRMED',
      summary: `Target timeline/deadline stated: ${rawMatch}.`,
      timelineSummary: rawMatch,
      evidence: extractExactSlice(originalText, concreteRegex),
    };
  }

  const vagueUrgencyRegex =
    /\b(asap|quickly|urgent(?:ly)?|soon\s+as\s+possible|right\s+away|immediately|rush|festive\s+rush|deadline|launch\s+soon)\b/i;
  if (vagueUrgencyRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Urgency or launch intent expressed without a concrete calendar date or milestone schedule.',
      timelineSummary: 'To Be Confirmed',
      evidence: extractExactSlice(originalText, vagueUrgencyRegex),
      clarificationNeeded: 'Confirm an exact target launch date and milestone review cadence.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'No target launch date, timeline, or duration stated.',
    timelineSummary: 'To Be Confirmed',
    evidence: '',
  };
}

/**
 * Detect pages/screens dimension.
 */
function detectPagesScreens(originalText) {
  const countPagesRegex =
    /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:core\s+|main\s+|key\s+|total\s+)?(?:pages?|screens?|views?|routes?)\b/i;
  const namedPagesRegex =
    /\b(?:pages?|screens?)\s*(?:include|:|-|such as)?\s*(?:Home|Landing|About|Contact|Shop|Product|Checkout|Dashboard|Overview|Reports|Billing|Settings|Login|Menu|Booking)[^.\n]*/i;
  const singlePageRegex = /\b(single[\s-]?page|one[\s-]?page|landing\s+page)\b/i;

  if (countPagesRegex.test(originalText)) {
    const matchStr = originalText.match(countPagesRegex)?.[0] || '';
    return {
      status: 'CONFIRMED',
      summary: `Explicit page/screen scope defined (${matchStr}).`,
      evidence: extractExactSlice(originalText, countPagesRegex),
    };
  }

  if (namedPagesRegex.test(originalText)) {
    return {
      status: 'CONFIRMED',
      summary: 'Specific pages/screens listed in the client message.',
      evidence: extractExactSlice(originalText, namedPagesRegex),
    };
  }

  if (singlePageRegex.test(originalText)) {
    return {
      status: 'CONFIRMED',
      summary: 'Single landing page scope specified.',
      evidence: extractExactSlice(originalText, singlePageRegex),
    };
  }

  const vaguePagesRegex =
    /\b(a\s+few\s+(?:pages?|screens?)|several\s+(?:pages?|screens?)|some\s+(?:pages?|screens?)|multiple\s+(?:pages?|screens?)|few\s+screens?)\b/i;
  if (vaguePagesRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Page or screen count is described vaguely without an exact list or count.',
      evidence: extractExactSlice(originalText, vaguePagesRegex),
      clarificationNeeded: 'Obtain an exact sitemap or enumerated list of screens.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'Number and names of pages or screens are not specified.',
    evidence: '',
  };
}

/**
 * Detect required features dimension across 15 capability categories.
 */
function detectFeatures(originalText) {
  const matchedFeatures = [];
  let primaryFeatureRegex = null;

  for (const feat of FEATURE_CATALOG) {
    if (feat.pattern.test(originalText)) {
      matchedFeatures.push(feat.label);
      if (!primaryFeatureRegex) {
        primaryFeatureRegex = feat.pattern;
      }
    }
  }

  const unboundedScopeRegex =
    /\b(etc\.?|and\s+more|similar\s+to\s+[A-Za-z0-9]+|like\s+(?:uber|airbnb|amazon|shopify|netflix|instagram|whatsapp|notion|linear|spotify|[A-Z][a-zA-Z0-9]{2,}))\b/i;
  const hasUnbounded = unboundedScopeRegex.test(originalText);

  if (matchedFeatures.length > 0 && !hasUnbounded) {
    return {
      status: 'CONFIRMED',
      features: matchedFeatures,
      summary: `Confirmed capabilities: ${matchedFeatures.join(', ')}.`,
      evidence: extractExactSlice(originalText, primaryFeatureRegex),
    };
  }

  if (matchedFeatures.length > 0 && hasUnbounded) {
    return {
      status: 'UNCLEAR',
      features: matchedFeatures,
      summary: `Identified ${matchedFeatures.join(', ')}, but scope includes unbounded phrasing ("etc.", "and more", or reference comparison).`,
      evidence:
        extractExactSlice(originalText, unboundedScopeRegex) ||
        extractExactSlice(originalText, primaryFeatureRegex),
      clarificationNeeded: 'Lock down the complete MVP feature list and remove open-ended phrasing.',
    };
  }

  if (hasUnbounded) {
    return {
      status: 'UNCLEAR',
      features: [],
      summary: 'Features are implied only via open-ended phrasing or product comparison without an explicit feature list.',
      evidence: extractExactSlice(originalText, unboundedScopeRegex),
      clarificationNeeded: 'Enumerate every functional requirement needed for launch.',
    };
  }

  const simpleOnlyRegex = /\bsimple\b/i;
  if (simpleOnlyRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      features: [],
      summary: 'Requested as "simple" without specifying concrete user flows or features.',
      evidence: extractExactSlice(originalText, simpleOnlyRegex),
      clarificationNeeded: 'Define the exact core workflows and MVP features.',
    };
  }

  return {
    status: 'MISSING',
    features: [],
    summary: 'No specific functional features or integrations stated.',
    evidence: '',
  };
}

/**
 * Detect design expectations dimension.
 */
function detectDesign(originalText) {
  const concreteDesignRegex =
    /\b(figma|sketch|adobe\s+xd|mockups?|wireframes?|design\s+system|brand\s+guidelines?|style\s+guide|brand\s+book|brand\s+logo\s+ready|color\s+palette)\b/i;
  if (concreteDesignRegex.test(originalText)) {
    return {
      status: 'CONFIRMED',
      summary: 'Concrete design assets or guidelines referenced.',
      evidence: extractExactSlice(originalText, concreteDesignRegex),
    };
  }

  const vagueDesignRegex =
    /\b(modern|clean|sleek|professional|attractive|user[\s-]?friendly|minimal(?:ist)?|beautiful|dark\s+mode|similar\s+to|kinda\s+like|like\s+(?:uber|airbnb|notion|linear)|redesign)\b/i;
  if (vagueDesignRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Subjective visual style or reference mentioned without brand guidelines or Figma mockups.',
      evidence: extractExactSlice(originalText, vagueDesignRegex),
      clarificationNeeded: 'Collect brand colors, logo files, and 2–3 visual reference links.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'No visual design direction, brand assets, or UI mockups mentioned.',
    evidence: '',
  };
}

/**
 * Detect content ownership dimension.
 */
function detectContentProvider(originalText) {
  const confirmedContentRegex =
    /\b(?:client|we|our\s+team|i|agency|you)\s+(?:will\s+|'ll\s+|already\s+)?(?:provide|supply|have|send|share|prepare|write)[^.\n]{0,60}?\b(?:copy|text|content|photos?|photography|images?|menu\s+photos|brand\s+logo|assets?|videos?)\b|\b(?:menu\s+photos|brand\s+logo|product\s+photography|text\s+copy|brand\s+assets?)\s+(?:are\s+|is\s+)?(?:ready|provided|available)\b/i;

  if (confirmedContentRegex.test(originalText)) {
    return {
      status: 'CONFIRMED',
      summary: 'Content and media ownership/readiness explicitly stated.',
      evidence: extractExactSlice(originalText, confirmedContentRegex),
    };
  }

  const vagueContentRegex =
    /\b(copywriting|content\s+writing|need\s+copy|need\s+photos|stock\s+images?|content\s+tbd)\b/i;
  if (vagueContentRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Content creation mentioned without confirming who supplies final copy and media.',
      evidence: extractExactSlice(originalText, vagueContentRegex),
      clarificationNeeded: 'Confirm who writes copy and provides images, plus asset delivery dates.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'Ownership of website copy, photography, and media assets is not specified.',
    evidence: '',
  };
}

/**
 * Detect hosting & domain dimension.
 */
function detectHosting(originalText) {
  const confirmedHostingRegex =
    /\b(vercel|netlify|aws|amazon\s+web\s+services|azure|gcp|google\s+cloud|heroku|render|railway|digitalocean|cloudflare|shopify(?:\s+plus)?|wordpress|webflow|firebase|hostinger|godaddy|namecheap|cpanel|existing\s+domain(?:\s+[a-z0-9.-]+)?|domain\s+[a-z0-9-]+\.[a-z]{2,})\b/i;

  if (confirmedHostingRegex.test(originalText)) {
    return {
      status: 'CONFIRMED',
      summary: 'Hosting platform or existing domain specified.',
      evidence: extractExactSlice(originalText, confirmedHostingRegex),
    };
  }

  const vagueHostingRegex = /\b(hosting|domain|deploy(?:ment)?|cloud\s+server|web\s+server)\b/i;
  if (vagueHostingRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Hosting or domain mentioned without specifying provider or domain ownership.',
      evidence: extractExactSlice(originalText, vagueHostingRegex),
      clarificationNeeded: 'Confirm target hosting provider and whether a domain is already registered.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'Hosting environment, deployment target, and domain ownership are unstated.',
    evidence: '',
  };
}

/**
 * Detect revisions dimension.
 */
function detectRevisions(originalText) {
  const confirmedRevisionsRegex =
    /\b(\d+|one|two|three|four|five)\s+(?:rounds?\s+of\s+)?(?:revisions?|feedback\s+rounds?|iterations?)\b/i;

  if (confirmedRevisionsRegex.test(originalText)) {
    return {
      status: 'CONFIRMED',
      summary: `Explicit revision allowance stated (${originalText.match(confirmedRevisionsRegex)?.[0]}).`,
      evidence: extractExactSlice(originalText, confirmedRevisionsRegex),
    };
  }

  const vagueRevisionsRegex =
    /\b(unlimited\s+revisions?|revisions?|feedback\s+rounds?|iterations?|minor\s+tweaks)\b/i;
  if (vagueRevisionsRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Revisions mentioned without a bounded round count.',
      evidence: extractExactSlice(originalText, vagueRevisionsRegex),
      clarificationNeeded: 'Define the exact number of included revision rounds and change-request policy.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'Number of included revision rounds is not specified.',
    evidence: '',
  };
}

/**
 * Detect acceptance criteria dimension.
 */
function detectAcceptanceCriteria(originalText) {
  const confirmedAcceptanceRegex =
    /\b(lighthouse\s*\d+\+?|wcag\s*(?:a|aa|aaa)|qa\s+tested|cross[\s-]?browser|chrome|safari|firefox|ios\/android|sign[\s-]?off|uat|unit\s+tests?|pci[\s-]?dss|gdpr|uptime\s+\d+(?:\.\d+)?%)\b/i;

  if (confirmedAcceptanceRegex.test(originalText)) {
    const evidence = extractExactSlice(originalText, confirmedAcceptanceRegex);
    return {
      status: 'CONFIRMED',
      summary: 'Measurable QA, browser/device support, or sign-off criteria stated.',
      acceptanceSummary: evidence,
      evidence,
    };
  }

  const vagueAcceptanceRegex =
    /\b(bug[\s-]?free|lightning[\s-]?fast|scalable|seo[\s-]?friendly|user[\s-]?friendly|high\s+performance|fast\s+loading)\b/i;
  if (vagueAcceptanceRegex.test(originalText)) {
    return {
      status: 'UNCLEAR',
      summary: 'Non-functional quality expectations stated without measurable QA or performance metrics.',
      acceptanceSummary: 'To Be Confirmed',
      evidence: extractExactSlice(originalText, vagueAcceptanceRegex),
      clarificationNeeded: 'Agree on concrete Lighthouse scores, supported browsers, and sign-off tests.',
    };
  }

  return {
    status: 'MISSING',
    summary: 'No QA benchmarks, browser matrix, or acceptance sign-off criteria defined.',
    acceptanceSummary: 'To Be Confirmed',
    evidence: '',
  };
}

/**
 * Compute coverage metrics across the 10 verified dimensions.
 *
 * @param {Array<object>} [dimensions=[]]
 */
export function computeDimensionCoverage(dimensions = []) {
  const total = CORE_DIMENSIONS.length;
  const confirmed = dimensions.filter((d) => d.status === 'CONFIRMED').length;
  const unclear = dimensions.filter((d) => d.status === 'UNCLEAR').length;
  const missing = dimensions.filter((d) => d.status === 'MISSING').length;
  const addressed = confirmed + unclear;
  return {
    total,
    confirmed,
    unclear,
    missing,
    coveragePercent: Math.round((addressed / total) * 100),
    confirmedPercent: Math.round((confirmed / total) * 100),
  };
}

const QUESTION_TEMPLATES = {
  channel: {
    priority: 'LOW',
    question:
      'Which primary communication channel and stakeholder should receive formal scope updates and approvals?',
    why: 'Centralizes feedback and prevents conflicting instructions across chats.',
    options: ['Email thread', 'Slack / Teams channel', 'Weekly call + written summary'],
  },
  pagesScreens: {
    priority: 'HIGH',
    question: 'Can you share the exact list of pages or screens required for the initial launch?',
    why: 'Page and screen count directly drives UI design, routing, and development effort.',
    options: ['1–3 core pages (Landing)', '4–6 pages (Standard site/app)', '7+ pages / full app'],
  },
  requiredFeatures: {
    priority: 'HIGH',
    question: 'Which specific user-facing features and admin capabilities must be included in MVP?',
    why: 'Prevents unpriced scope creep from ambiguous buzzwords or open-ended "etc." clauses.',
    options: ['Core info + Contact form', 'Auth + Dashboard + Payments', 'Custom workflow (list below)'],
  },
  designExpectations: {
    priority: 'MEDIUM',
    question:
      'Do you have existing Figma designs, brand guidelines, or 2–3 reference websites we should follow?',
    why: 'Separates custom UI/UX design effort from implementation of supplied assets.',
    options: ['Figma mockups ready', 'Brand kit only (need UI design)', 'Need full branding + UI/UX'],
  },
  contentProvider: {
    priority: 'MEDIUM',
    question:
      'Who will supply the final text copy, photography, product data, and media assets—and by when?',
    why: 'Missing client content is the most common cause of project launch delays.',
    options: ['Client provides all copy & media', 'Client provides media; agency writes copy', 'Agency handles all content'],
  },
  budgetRange: {
    priority: 'HIGH',
    question: 'What is your approved budget range and preferred currency for this project?',
    why: 'Aligns technical architecture, third-party tools, and MVP scope with commercial reality.',
    options: ['Under $2,000 / ₹1.5L', '$2,000–$5,000 / ₹1.5L–₹4L', '$5,000+ / ₹4L+'],
  },
  deadlineTimeline: {
    priority: 'HIGH',
    question: 'What is your target launch date, and are there any external event or campaign deadlines?',
    why: 'Determines team allocation, phased rollout options, and review turnaround expectations.',
    options: ['2–4 weeks', '4–8 weeks', 'Flexible / phased delivery'],
  },
  hostingDomain: {
    priority: 'MEDIUM',
    question: 'Where should the application be hosted, and do you already own the target domain name?',
    why: 'Clarifies infrastructure setup, DNS access, and recurring hosting costs.',
    options: ['Vercel / Netlify + existing domain', 'AWS / Cloud VPS', 'Need hosting & domain setup'],
  },
  revisions: {
    priority: 'LOW',
    question: 'How many rounds of design and functional revisions should be included before final sign-off?',
    why: 'Establishes clear boundaries between included polish and paid change requests.',
    options: ['2 revision rounds', '3 revision rounds', 'Time-and-materials after 1st draft'],
  },
  acceptanceCriteria: {
    priority: 'LOW',
    question: 'What QA, browser/device compatibility, and performance benchmarks define final acceptance?',
    why: 'Ensures objective sign-off criteria with no ambiguity at handoff.',
    options: ['Desktop + Mobile latest Chrome/Safari', 'Lighthouse 90+ & WCAG AA', 'Custom UAT checklist'],
  },
};

/**
 * Generate prioritized clarification questions with 2–3 quick answer options.
 */
function buildQuestions(dimensions, vagueTerms) {
  const highRiskDims = new Set(
    (vagueTerms || []).filter((v) => v.riskLevel === 'HIGH').map((v) => v.dimensionKey)
  );

  const priorityOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const weightByKey = new Map(CORE_DIMENSIONS.map((d) => [d.key, d.weight]));
  const questions = [];

  for (const dim of dimensions) {
    if (dim.status === 'CONFIRMED') continue;
    const tpl = QUESTION_TEMPLATES[dim.key];
    if (!tpl) continue;

    let priority = tpl.priority;
    if (dim.downgradedFrom === 'CONFIRMED' || highRiskDims.has(dim.key)) {
      priority = 'HIGH';
    }

    const questionText =
      dim.status === 'UNCLEAR' && dim.evidence
        ? `Regarding "${dim.evidence.slice(0, 75)}${dim.evidence.length > 75 ? '…' : ''}" — ${tpl.question.charAt(0).toLowerCase()}${tpl.question.slice(1)}`
        : tpl.question;

    questions.push({
      id: `q-${dim.key}-${questions.length + 1}`,
      dimensionKey: dim.key,
      dimensionLabel: dim.label,
      priority,
      question: questionText,
      reason: `${tpl.why} Quick options: ${tpl.options.join(' | ')}`,
      resolved: false,
      answer: '',
    });
  }

  questions.sort((a, b) => {
    const pDiff = (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2);
    if (pDiff !== 0) return pDiff;
    return (weightByKey.get(b.dimensionKey) ?? 0) - (weightByKey.get(a.dimensionKey) ?? 0);
  });

  return questions;
}

/**
 * Generate deliverables checklist separated into Confirmed Deliverables and Clarification Tasks.
 */
function buildDeliverables(dimensions, detectedFeatures) {
  const deliverables = [];
  let counter = 1;
  const byKey = new Map(dimensions.map((d) => [d.key, d]));

  const pagesDim = byKey.get('pagesScreens');
  if (pagesDim?.status === 'CONFIRMED') {
    deliverables.push({
      id: `del-${counter++}`,
      title: 'Confirmed Deliverable: Core Pages & Navigation Architecture',
      description: pagesDim.summary,
      status: 'CONFIRMED',
      dimensionKey: 'pagesScreens',
      included: true,
    });
  }

  const featuresDim = byKey.get('requiredFeatures');
  if (featuresDim?.status === 'CONFIRMED' && detectedFeatures.length > 0) {
    for (const feat of detectedFeatures.slice(0, 6)) {
      deliverables.push({
        id: `del-${counter++}`,
        title: `Confirmed Deliverable: ${feat}`,
        description: `Verified from client request ("${featuresDim.evidence.slice(0, 80)}").`,
        status: 'CONFIRMED',
        dimensionKey: 'requiredFeatures',
        included: true,
      });
    }
  } else if (featuresDim?.status === 'CONFIRMED') {
    deliverables.push({
      id: `del-${counter++}`,
      title: 'Confirmed Deliverable: Core Functional Implementation',
      description: featuresDim.summary,
      status: 'CONFIRMED',
      dimensionKey: 'requiredFeatures',
      included: true,
    });
  }

  const designDim = byKey.get('designExpectations');
  if (designDim?.status === 'CONFIRMED') {
    deliverables.push({
      id: `del-${counter++}`,
      title: 'Confirmed Deliverable: UI Implementation from Supplied Design Assets',
      description: designDim.summary,
      status: 'CONFIRMED',
      dimensionKey: 'designExpectations',
      included: true,
    });
  }

  const hostingDim = byKey.get('hostingDomain');
  if (hostingDim?.status === 'CONFIRMED') {
    deliverables.push({
      id: `del-${counter++}`,
      title: 'Confirmed Deliverable: Production Deployment & Domain Configuration',
      description: hostingDim.summary,
      status: 'CONFIRMED',
      dimensionKey: 'hostingDomain',
      included: true,
    });
  }

  const acceptDim = byKey.get('acceptanceCriteria');
  if (acceptDim?.status === 'CONFIRMED') {
    deliverables.push({
      id: `del-${counter++}`,
      title: 'Confirmed Deliverable: QA Verification & Sign-Off Testing',
      description: acceptDim.summary,
      status: 'CONFIRMED',
      dimensionKey: 'acceptanceCriteria',
      included: true,
    });
  }

  for (const dim of dimensions) {
    if (dim.status === 'CONFIRMED' || dim.key === 'channel') continue;
    const isCritical = ['budgetRange', 'deadlineTimeline', 'pagesScreens', 'requiredFeatures'].includes(
      dim.key
    );
    deliverables.push({
      id: `del-${counter++}`,
      title: `Clarification Task: Lock ${dim.label}`,
      description: dim.clarificationNeeded || dim.summary,
      status: isCritical ? 'BLOCKED' : 'PROPOSED',
      dimensionKey: dim.key,
      included: false,
    });
  }

  return deliverables;
}

/**
 * Assemble structured zero-assumption BriefSchema payload.
 */
function buildStructuredBrief({
  title,
  projectType,
  targetAudience,
  channel,
  dimensions,
  detectedFeatures,
  budgetInfo,
  deadlineInfo,
  acceptanceInfo,
  readiness,
}) {
  const byKey = new Map(dimensions.map((d) => [d.key, d]));

  const confirmedScope = dimensions
    .filter((d) => d.status === 'CONFIRMED' && d.key !== 'channel')
    .map((d) => `${d.label}: ${d.summary}`);

  if (confirmedScope.length === 0) {
    confirmedScope.push('To Be Confirmed — no dimensions backed by verifiable scope specifics yet.');
  }

  const openAssumptions = dimensions
    .filter((d) => d.status === 'UNCLEAR')
    .map((d) => `${d.label}: ${d.summary}`);

  const missingDecisions = dimensions
    .filter((d) => d.status === 'MISSING')
    .map((d) => `${d.label}: To Be Confirmed`);

  const pagesText =
    byKey.get('pagesScreens')?.status === 'CONFIRMED'
      ? byKey.get('pagesScreens').summary
      : 'To Be Confirmed';
  const featuresText =
    detectedFeatures.length > 0 ? detectedFeatures.join(', ') : 'To Be Confirmed';
  const hostingText =
    byKey.get('hostingDomain')?.status === 'CONFIRMED'
      ? byKey.get('hostingDomain').summary
      : 'To Be Confirmed';
  const contentText =
    byKey.get('contentProvider')?.status === 'CONFIRMED'
      ? byKey.get('contentProvider').summary
      : 'To Be Confirmed';
  const revisionsText =
    byKey.get('revisions')?.status === 'CONFIRMED'
      ? byKey.get('revisions').summary
      : 'To Be Confirmed';

  const timelineSummary =
    byKey.get('deadlineTimeline')?.status === 'CONFIRMED'
      ? deadlineInfo.timelineSummary || byKey.get('deadlineTimeline').summary
      : 'To Be Confirmed';
  const budgetSummary =
    byKey.get('budgetRange')?.status === 'CONFIRMED'
      ? budgetInfo.budgetSummary || byKey.get('budgetRange').summary
      : 'To Be Confirmed';
  const acceptanceSummary =
    byKey.get('acceptanceCriteria')?.status === 'CONFIRMED'
      ? acceptanceInfo.acceptanceSummary || byKey.get('acceptanceCriteria').summary
      : 'To Be Confirmed';

  const overview =
    `Project Type: ${projectType}. Received via ${channel}. ` +
    `Readiness is ${readiness.score}/100 (${readiness.label}) with ${readiness.confirmedCount} confirmed, ` +
    `${readiness.unclearCount} unclear, and ${readiness.missingCount} missing dimensions.`;

  const notes = [
    `## Project Brief — ${title}`,
    `- **Project Type**: ${projectType}`,
    `- **Target Audience**: ${targetAudience}`,
    `- **Confirmed Scope / Pages**: ${pagesText}`,
    `- **Functional Requirements**: ${featuresText}`,
    `- **Out-of-Scope / Unconfirmed Items**: ${
      missingDecisions.length > 0 ? missingDecisions.join('; ') : 'None'
    }`,
    `- **Timeline & Budget**: Timeline: ${timelineSummary} | Budget: ${budgetSummary}`,
    `- **Technical & Hosting**: ${hostingText}`,
    `- **Content & Revisions**: Content: ${contentText} | Revisions: ${revisionsText}`,
    `- **Definition of Done**: ${acceptanceSummary}`,
  ].join('\n');

  return {
    title,
    overview,
    targetAudience,
    confirmedScope,
    openAssumptions,
    missingDecisions,
    timelineSummary,
    budgetSummary,
    acceptanceSummary,
    notes,
  };
}

/**
 * Run deterministic, zero-assumption rule-based requirement analysis.
 * Operates completely offline without GEMINI_API_KEY.
 *
 * @param {{ rawText?: string, channel?: string, projectHint?: string }} [input]
 * @returns {import('zod').infer<typeof AnalysisResultSchema>}
 */
export function runFallbackAnalysis({ rawText = '', channel = 'WhatsApp', projectHint = '' } = {}) {
  const safeChannel = ChannelSchema.parse(channel);
  const safeHint = typeof projectHint === 'string' ? projectHint.trim() : '';
  const { originalText, normalizedText, isEmpty } = normalizeTextInput(rawText);
  const now = new Date().toISOString();
  const id = `brief-${crypto.randomUUID().slice(0, 12)}`;

  const { projectType, title, targetAudience } = detectProjectContext(originalText, safeHint);
  const vagueTerms = isEmpty ? [] : detectCombinedVagueTerms(originalText);

  let rawDimensions;
  let detectedFeatures = [];
  let budgetInfo = { status: 'MISSING', budgetSummary: 'To Be Confirmed' };
  let deadlineInfo = { status: 'MISSING', timelineSummary: 'To Be Confirmed' };
  let acceptanceInfo = { status: 'MISSING', acceptanceSummary: 'To Be Confirmed' };

  if (isEmpty) {
    rawDimensions = CORE_DIMENSIONS.map((d) => ({
      key: d.key,
      status: 'MISSING',
      summary: 'No client message text provided.',
      evidence: '',
      clarificationNeeded: `Provide client message details for ${d.label.toLowerCase()}.`,
    }));
  } else {
    const channelEvidence =
      extractExactSlice(originalText, /\S[\s\S]{0,100}/) || originalText.trim().slice(0, 100);
    const pagesInfo = detectPagesScreens(originalText);
    const featuresInfo = detectFeatures(originalText);
    const designInfo = detectDesign(originalText);
    const contentInfo = detectContentProvider(originalText);
    budgetInfo = detectBudget(originalText);
    deadlineInfo = detectDeadline(originalText);
    const hostingInfo = detectHosting(originalText);
    const revisionsInfo = detectRevisions(originalText);
    acceptanceInfo = detectAcceptanceCriteria(originalText);
    detectedFeatures = featuresInfo.features || [];

    rawDimensions = [
      {
        key: 'channel',
        status: channelEvidence.length >= 2 ? 'CONFIRMED' : 'MISSING',
        summary: `Client message received via ${safeChannel}.`,
        evidence: channelEvidence,
      },
      { key: 'pagesScreens', ...pagesInfo },
      { key: 'requiredFeatures', ...featuresInfo },
      { key: 'designExpectations', ...designInfo },
      { key: 'contentProvider', ...contentInfo },
      { key: 'budgetRange', ...budgetInfo },
      { key: 'deadlineTimeline', ...deadlineInfo },
      { key: 'hostingDomain', ...hostingInfo },
      { key: 'revisions', ...revisionsInfo },
      { key: 'acceptanceCriteria', ...acceptanceInfo },
    ];
  }

  // Enforce M4 verbatim quotation verification across all 10 dimensions
  const { dimensions, verificationLog, stats } = enforceEvidenceVerification(
    rawDimensions,
    originalText
  );

  const readiness = computeReadinessScore(dimensions, vagueTerms);
  const coverage = computeDimensionCoverage(dimensions);
  const questions = buildQuestions(dimensions, vagueTerms);
  const deliverables = buildDeliverables(dimensions, detectedFeatures);
  const brief = buildStructuredBrief({
    title,
    projectType,
    targetAudience,
    channel: safeChannel,
    dimensions,
    detectedFeatures,
    budgetInfo,
    deadlineInfo,
    acceptanceInfo,
    readiness,
  });

  const pipelineTrace = [
    {
      step: '01 Text Normalization',
      status: isEmpty ? 'adjusted' : 'completed',
      detail: isEmpty
        ? 'Input text was empty or whitespace-only; all dimensions remain MISSING.'
        : `Preserved ${originalText.length} source characters and normalized text for rule matching.`,
    },
    {
      step: '02 Deterministic Feature & Entity Extraction',
      status: 'completed',
      detail: `Classified as "${projectType}" with ${detectedFeatures.length} detected feature group(s) across 10 dimensions.`,
    },
    {
      step: '03 Vague-Term Audit',
      status: 'completed',
      detail: `Detected ${vagueTerms.length} ambiguous term(s) (${vagueTerms.filter((v) => v.riskLevel === 'HIGH').length} HIGH risk).`,
    },
    {
      step: '04 Verbatim Evidence Guard',
      status: stats.downgradedCount > 0 ? 'adjusted' : 'completed',
      detail: `Verified ${stats.verifiedCount} quote(s), downgraded ${stats.downgradedCount}, missing ${stats.missingCount}.`,
    },
    {
      step: '05 Readiness & Brief Assembly',
      status: 'completed',
      detail: `Readiness ${readiness.score}/100 (${readiness.label}); ${coverage.coveragePercent}% dimensions addressed; ${questions.length} questions, ${deliverables.length} deliverables.`,
    },
  ];

  const candidate = {
    id,
    title,
    channel: safeChannel,
    projectHint: safeHint,
    rawText: originalText,
    normalizedText,
    engine: 'rule-based',
    createdAt: now,
    updatedAt: now,
    readinessScore: readiness.score,
    readinessBreakdown: readiness,
    dimensions,
    vagueTerms,
    questions,
    deliverables,
    brief,
    verificationLog,
    pipelineTrace,
  };

  return AnalysisResultSchema.parse(candidate);
}

