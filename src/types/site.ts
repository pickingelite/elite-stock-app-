export type Locale = 'ar' | 'en';
export type ThemeMode = 'light' | 'dark';

export interface NavLinkItem {
  id: string;
  label: string;
  href: string;
}

export interface HeroMetric {
  value: string;
  label: string;
  context: string;
}

export interface ComparisonPoint {
  dimension: string;
  internal: string;
  eliteStandard: string;
}

export interface ServiceItem {
  index: string;
  title: string;
  subtitle: string;
  description: string;
  deliverables: string[];
  image?: string;
  imageAlt?: string;
  featured?: boolean;
}

export interface MethodologyPhase {
  id: string;
  step: string;
  title: string;
  summary: string;
  checkpoints: string[];
  outputMetric: string;
}

export interface SectorItem {
  code: string;
  title: string;
  description: string;
  metric: string;
}

export interface PartnerItem {
  id: string;
  name: string;
  sector: string;
  scope: string;
  logo: string;
  logoBg: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface EliteAppStep {
  index: string;
  title: string;
  description: string;
}

export interface EliteAppMode {
  id: 'invoices' | 'mobile-count';
  tabLabel: string;
  headline: string;
  summary: string;
  steps: EliteAppStep[];
}

export interface EliteAppSectorHighlight {
  title: string;
  points: string[];
}

export interface SiteContent {
  brandName: string;
  navLinks: NavLinkItem[];
  navCta: string;
  themeLabels: {
    toDark: string;
    toLight: string;
  };
  langToggleLabel: string;
  hero: {
    kickerParts: string[];
    headline: string;
    description: string;
    primaryCta: string;
    secondaryCta: string;
    image: string;
    imageAlt: string;
    metrics: HeroMetric[];
  };
  whyIndependent: {
    kicker: string;
    title: string;
    subtitle: string;
    columnHeaders: {
      dimension: string;
      internal: string;
      independent: string;
    };
    rows: ComparisonPoint[];
  };
  services: {
    kicker: string;
    title: string;
    subtitle: string;
    items: ServiceItem[];
  };
  eliteApp: {
    kicker: string;
    title: string;
    subtitle: string;
    targetAudience: string[];
    demoWhatsappCta: string;
    demoWhatsappPrefill: string;
    openDedicatedLabel: string;
    backToHomeLabel: string;
    image: string;
    imageAlt: string;
    modes: EliteAppMode[];
    sectorHighlights: EliteAppSectorHighlight[];
  };
  methodology: {
    kicker: string;
    title: string;
    subtitle: string;
    image: string;
    imageAlt: string;
    deliverablesHeading: string;
    phases: MethodologyPhase[];
  };
  sectors: {
    kicker: string;
    title: string;
    subtitle: string;
    items: SectorItem[];
  };
  partners: {
    kicker: string;
    title: string;
    subtitle: string;
    items: PartnerItem[];
  };
  faq: {
    kicker: string;
    title: string;
    subtitle: string;
    items: FaqItem[];
  };
  contact: {
    kicker: string;
    title: string;
    subtitle: string;
    highlights: string[];
    form: {
      companyLabel: string;
      companyPlaceholder: string;
      nameLabel: string;
      namePlaceholder: string;
      emailLabel: string;
      emailPlaceholder: string;
      phoneLabel: string;
      phonePlaceholder: string;
      serviceLabel: string;
      serviceOptions: string[];
      scaleLabel: string;
      scaleOptions: string[];
      notesLabel: string;
      notesPlaceholder: string;
      submitLabel: string;
      validationError: string;
      successTitle: string;
      successMessage: string;
      resetLabel: string;
    };
  };
  footer: {
    summary: string;
    linksTitle: string;
    contactTitle: string;
    email: string;
    phone: string;
    location: string;
    copyright: string;
  };
}
