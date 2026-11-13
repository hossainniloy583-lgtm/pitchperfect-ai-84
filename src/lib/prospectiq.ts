export const APP_NAME = "Rover";
export const TAGLINE = "Know what to pitch before you reach out.";

export const INDUSTRIES = [
  "Restaurant",
  "Cafe",
  "Fashion",
  "E-commerce",
  "Real Estate",
  "Healthcare",
  "Dental",
  "Fitness",
  "Beauty",
  "Automotive",
  "Education",
  "Professional Services",
  "Hospitality",
  "Construction",
  "Technology",
  "Finance",
  "Other",
] as const;

export const SERVICES = [
  "Branding",
  "Graphic Design",
  "Website Design",
  "Website Development",
  "Social Media Management",
  "SEO",
  "Google Ads",
  "Meta Ads",
  "Content Creation",
  "Email Marketing",
  "UI/UX Design",
  "Video Production",
  "Other",
] as const;

export const ACCOUNT_TYPES = [
  "Freelancer",
  "Creative Agency",
  "Marketing Agency",
  "Web Agency",
  "Sales Professional",
  "Consultant",
  "Other",
] as const;

export const STATUSES = [
  "New",
  "Reviewed",
  "Ready to Contact",
  "Contacted",
  "Replied",
  "Meeting Booked",
  "Qualified",
  "Won",
  "Lost",
] as const;

export type ProspectStatus = (typeof STATUSES)[number];

export const CHANNELS = [
  { key: "email", label: "Email" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "instagram", label: "Instagram" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "follow_up", label: "Follow-Up" },
] as const;

export type ChannelKey = (typeof CHANNELS)[number]["key"];

export const COUNTRIES = [
  "Bangladesh",
  "India",
  "Pakistan",
  "United States",
  "United Kingdom",
  "Canada",
  "Australia",
  "United Arab Emirates",
  "Saudi Arabia",
  "Qatar",
  "Singapore",
  "Malaysia",
  "Germany",
  "France",
  "Netherlands",
  "Spain",
  "Italy",
  "Sweden",
  "Norway",
  "Denmark",
  "Ireland",
  "New Zealand",
  "South Africa",
  "Nigeria",
  "Kenya",
  "Egypt",
  "Turkey",
  "Indonesia",
  "Philippines",
  "Japan",
  "Other",
];

export const PLANS = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    period: "",
    limit: 10,
    cta: "Start Free",
    features: ["10 prospect analyses", "3 full reports each month", "50 lead contact reveals", "Email & LinkedIn outreach", "Star & save prospects"],
  },
  {
    id: "starter",
    name: "Starter",
    price: "$12",
    period: "/month",
    limit: 100,
    cta: "Choose Starter",
    features: [
      "100 analyses/month",
      "200 lead contact reveals",
      "Everything in Free",
      "Full opportunity reports",
      "All outreach channels",
      "Star & save prospects",
      "PDF report export",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: "$29",
    period: "/month",
    limit: 250,
    popular: true,
    cta: "Choose Pro",
    features: [
      "250 analyses/month",
      "400 lead contact reveals",
      "Everything in Starter",
      "Advanced prospect analysis & reports",
      "Unlimited outreach generation",
      "Lead pipeline board",
      "PDF, Excel & Google Sheets export",
    ],
  },
  {
    id: "agency",
    name: "Agency",
    price: "$59",
    period: "/month",
    limit: 2000,
    cta: "Choose Agency",
    features: [
      "2,000 analyses/month",
      "5,000 lead contact reveals",
      "Everything in Pro",
      "Client workspaces",
      "Agency task board",
      "Branded reports",
    ],
  },
] as const;

export type SectionAnalysis = {
  score: number;
  strengths: string[];
  issues: string[];
  opportunities: string[];
  confidence?: string;
  evidence?: string;
};

export type RecommendedService = {
  service: string;
  match: number;
  why: string;
  deliverables: string[];
  pitch_angle: string;
  outside_user_services?: boolean;
};

export type TopOpportunity = {
  title: string;
  impact: string;
  description: string;
  suggested_service: string;
  confidence?: string;
  evidence?: string;
};

export type QuickWin = { title: string; impact: string; difficulty: string };
export type SalesAngle = { title: string; script: string };
export type Observation = { type: string; text: string; confidence?: string; evidence?: string };

export type AnalysisReport = {
  business_summary: string;
  opportunity_score: number;
  confidence_score: number;
  priority: string;
  score_explanation: string;
  executive_summary: string;
  observations: Observation[];
  top_opportunities: TopOpportunity[];
  website_analysis: SectionAnalysis;
  social_analysis: SectionAnalysis;
  branding_analysis: SectionAnalysis;
  marketing_analysis: SectionAnalysis;
  recommended_services: RecommendedService[];
  ideas_outside_offers?: string[];
  offers_used?: string[];
  quick_wins: QuickWin[];
  sales_angles: SalesAngle[];
  outreach: Record<string, string>;
};

export function priorityFromScore(score: number) {
  if (score >= 80) return "High";
  if (score >= 60) return "Medium";
  return "Low";
}

export function scoreToneClass(score: number | null | undefined) {
  if (score == null) return "text-muted-foreground";
  if (score >= 80) return "text-success";
  if (score >= 60) return "text-warning";
  return "text-muted-foreground";
}

export function normalizeUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function isValidUrl(value: string) {
  if (!value.trim()) return true;
  try {
    const url = new URL(normalizeUrl(value));
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".");
  } catch {
    return false;
  }
}
