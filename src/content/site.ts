/**
 * All page content lives here. Components only render what this file exports.
 *
 * `todo('…')` marks information that could not be confirmed (the public
 * LinkedIn view hides job titles, dates, skills and projects). Every todo is
 * rendered inside a dashed frame so it cannot be mistaken for real
 * content. Replace it with a plain string and the frame disappears.
 */

export interface Todo {
  todo: string;
}
export type Text = string | Todo;

export const todo = (hint: string): Todo => ({ todo: hint });
export const isTodo = (value: Text): value is Todo => typeof value !== 'string';
export const plain = (value: Text): string => (isTodo(value) ? value.todo : value);

export interface Project {
  /** Stable id, used for anchors. */
  id: string;
  title: string;
  year: Text;
  summary: Text;
  contribution: Text;
  stack: Text[];
  result: Text;
  /** Live URL or case study. Leave as todo to hide the link. */
  href?: Text;
}

export interface Station {
  period: Text;
  role: Text;
  organisation: Text;
  place: Text;
}

export interface Service {
  /** Which form the blocks take for it, see src/scripts/flut/shapes.ts. */
  shape: 'browser' | 'phone' | 'servers' | 'agents' | 'knot';
  title: string;
  text: string;
  stack: string[];
  /** Where it is in use. */
  reference: string;
  /** Only shown where the 3D models really run. */
  hint?: string;
}

export interface StackLayer {
  label: string;
  items: string[];
}

const linkedin = 'https://www.linkedin.com/in/umut-tufanoglu-15ab15149/';

export const site = {
  /** Confirm the domain before launch (also set in astro.config.mjs). */
  url: 'https://umuttufanoglu.dev',
  locale: 'de_DE',
  lang: 'de',

  name: { first: 'Umut', last: 'Tufanoglu', full: 'Umut Tufanoglu' },
  role: 'Digital Solutions Architect',
  location: 'Schwerte an der Ruhr',
  employer: {
    name: 'GSVI Gregor & Strozik Visual Identity',
    short: 'GSVI',
    city: 'Bochum',
  },

  seo: {
    title: 'Umut Tufanoglu – Digital Solutions Architect aus Schwerte',
    description:
      'Portfolio von Umut Tufanoglu, Digital Solutions Architect und Full-Stack-Entwickler aus Schwerte an der Ruhr: Projekte, Erfahrung, Fähigkeiten und Kontakt.',
  },

  nav: [
    { label: 'Projekte', href: '#projekte' },
    { label: 'Leistungen', href: '#leistungen' },
    { label: 'Technologien', href: '#technologien' },
    { label: 'Erfahrung', href: '#erfahrung' },
    { label: 'Über mich', href: '#ueber-mich' },
    { label: 'Kontakt', href: '#kontakt' },
  ],

  links: {
    linkedin,
    email: '28development@gmail.com' as Text,
    github: 'https://github.com/28development' as Text,
  },

  hero: {
    heading: 'Ich entwickle digitale Produkte, von der Architektur bis zum Betrieb.',
    lead: 'Umut Tufanoglu, Digital Solutions Architect bei GSVI in Bochum. Full-Stack-Entwickler seit 2014 mit Schwerpunkt auf Web-Plattformen, mobilen Apps und Backend-Systemen.',
    primary: { label: 'Projekte ansehen', href: '#projekte' },
    secondary: { label: 'Kontakt aufnehmen', href: '#kontakt' },
  },

  services: {
    heading: 'Leistungen',
    intro: 'Ich übernehme ein Produkt vollständig oder einzelne Teile davon.',
    items: [
      {
        shape: 'browser',
        title: 'Web-Plattformen',
        text: 'Websites und Webanwendungen mit CMS, Nutzerkonten und Dashboards, ausgelegt auf kurze Ladezeiten und einfache redaktionelle Pflege.',
        stack: ['Next.js', 'React', 'Laravel', 'Payload CMS'],
        reference: 'Akafö: Website, CMS und Dashboard für Studierende',
      },
      {
        shape: 'phone',
        title: 'Mobile Apps',
        text: 'Apps für iOS und Android, plattformübergreifend mit Flutter oder nativ mit Swift, angebunden an dasselbe Backend wie die Webanwendung.',
        stack: ['Flutter', 'Swift'],
        reference: 'Akafö-App mit Flutter, TossPost für iOS mit Swift',
      },
      {
        shape: 'servers',
        title: 'Backend und Architektur',
        text: 'Systemarchitektur, Datenmodelle, Schnittstellen und Echtzeit-Kommunikation, von der Planung bis zur Umsetzung.',
        stack: ['Laravel', 'NestJS', 'GraphQL', 'PostgreSQL', 'WebRTC'],
        reference: 'TossPost: Mail-Empfang, öffentliche REST-API und Echtzeit-Postfach',
      },
      {
        shape: 'agents',
        title: 'KI-Integration',
        text: 'KI-Agenten und MCP-Server, die mit bestehenden Systemen arbeiten, einschließlich der Orchestrierung mehrerer Agenten.',
        stack: ['MCP', 'TypeScript', 'Laravel'],
        reference: 'TossPost: MCP-Server, über den KI-Agenten Postfächer nutzen',
      },
      {
        shape: 'knot',
        title: '3D und Animation',
        text: 'Interaktive 3D-Darstellungen und Animationen im Browser, die auch auf mobilen Geräten flüssig laufen.',
        stack: ['WebGL', 'Three.js', 'GSAP'],
        reference: 'Invite Studio: animierte Einladungen mit 3D-Effekten',
        hint: 'Die Modelle auf dieser Seite lassen sich mit Maus oder Finger drehen.',
      },
    ] satisfies Service[] as Service[],
  },

  performance: {
    heading: 'Performance dieser Website',
    text: 'Statisch ausgeliefert, ohne JavaScript-Framework, mit eigens entwickeltem WebGL-Renderer. Alle Werte werden live in diesem Browser gemessen.',
  },

  projects: {
    heading: 'Ausgewählte Projekte',
    intro: 'Drei Produkte im laufenden Betrieb, zwei davon vollständig in Eigenregie entwickelt.',
    items: [
      {
        id: 'tosspost',
        title: 'TossPost',
        year: 'Seit 2025',
        summary:
          'Dienst für temporäre E-Mail-Adressen ohne Anmeldung. Adresse und Nachrichten werden nach Ablauf automatisch gelöscht. Bestätigungscodes werden erkannt, Tracking-Pixel blockiert, und das Postfach lässt sich per QR-Code auf das Smartphone übertragen.',
        /** The repository has a single author. */
        contribution:
          'Eigenes Produkt. Konzept, Gestaltung und Entwicklung von Web-App, Mail-Empfang, REST-API, MCP-Server und iOS-App.',
        /** From the repository's composer.json, package.json and ios folder. */
        stack: ['Laravel', 'Inertia', 'React', 'TypeScript', 'Tailwind CSS', 'Laravel Reverb', 'MCP', 'Swift'],
        result: 'Live unter tosspost.com, mit öffentlicher API und DNS-Werkzeugen',
        href: 'https://tosspost.com',
      },
      {
        id: 'akafoe',
        title: 'Akafö',
        year: 'Seit 2024',
        summary:
          'Digitale Plattform des Studierendenwerks für die Bochumer Hochschulen und die Westfälische Hochschule. Sie umfasst die Website mit Gastronomie, Studienfinanzierung, Wohnen und Events, ein persönliches Dashboard und eine App für Studierende.',
        contribution:
          'IT-Lead für das gesamte Projekt bei GSVI. Verantwortlich für Architektur, Backend, Server, Frontend und Mobile-App.',
        /** From the repositories of the website, the CMS, the platform and the app. */
        stack: ['Next.js', 'React', 'TypeScript', 'Tailwind CSS', 'Payload CMS', 'PostgreSQL', 'Laravel', 'Flutter'],
        result: 'Live unter akafoe.de',
        href: 'https://www.akafoe.de',
      },
      {
        id: 'invite-studio',
        title: 'Invite Studio',
        year: 'Seit 2026',
        summary:
          'Plattform für digitale Einladungen zu Hochzeiten, Verlobungen, Henna-Abenden und Geburtstagen. Gastgeber wählen eine animierte Vorlage mit 3D-Effekten, verschicken einen privaten Link und erhalten die Zusagen online.',
        contribution: 'Eigenes Produkt. Konzept, Gestaltung, Entwicklung und Betrieb.',
        /** From the repository's composer.json and package.json. */
        stack: ['Laravel', 'Inertia', 'React', 'TypeScript', 'Tailwind CSS', 'GSAP', 'Three.js', 'Stripe'],
        result: 'Live unter invitestudio.de, auf Deutsch, Türkisch und Englisch',
        href: 'https://invitestudio.de',
      },
    ] satisfies Project[] as Project[],
  },

  stack: {
    heading: 'Technologien',
    intro: 'Geordnet nach Schichten, vom Frontend bis zur Datenhaltung. Die Auswahl zeigt, was in welchem Projekt im Einsatz ist.',
    all: 'Alle',
    /** Top to bottom, from the surface to the ground. Which project uses what follows from the projects' own lists. */
    layers: [
      { label: 'Frontend', items: ['TypeScript', 'JavaScript', 'React', 'Next.js', 'Vue.js', 'Angular', 'Inertia', 'Tailwind CSS'] },
      { label: '3D und Animation', items: ['WebGL', 'Three.js', 'GSAP'] },
      { label: 'Mobile', items: ['Flutter', 'Swift'] },
      { label: 'Echtzeit und KI', items: ['WebRTC', 'Socket.IO', 'Laravel Reverb', 'MCP'] },
      { label: 'Backend und Schnittstellen', items: ['PHP', 'Laravel', 'NestJS', 'Express.js', 'GraphQL', 'Apollo GraphQL', 'Stripe'] },
      { label: 'Daten und CMS', items: ['PostgreSQL', 'MongoDB', 'Prisma', 'Payload CMS'] },
    ] satisfies StackLayer[] as StackLayer[],
  },

  about: {
    heading: 'Über mich',
    paragraphs: [
      'Seit 2014 arbeite ich als Full-Stack-Entwickler. In dieser Zeit habe ich in sieben Unternehmen Software entwickelt, vom kleinen Werkzeug bis zur großen Plattform.',
      'Bei GSVI in Bochum leite ich die Entwicklung der digitalen Plattform für das Akafö. Architektur, Backend, Server, Frontend und Mobile-App liegen in meiner Verantwortung.',
      'Mein aktueller Schwerpunkt ist KI-Orchestrierung: der koordinierte Einsatz mehrerer KI-Agenten in der Softwareentwicklung, mit verlässlicher Software als Ergebnis.',
    ],
    principlesLabel: 'Arbeitsweise',
    principles: [
      'Anforderungen vor der Umsetzung klären',
      'Sorgfalt in Gestaltung und Code',
      'Kurze Ladezeiten, ruhige Animationen',
      'Verständlicher Code, den andere übernehmen können',
    ],
    facts: [
      { label: 'Position', value: 'Digital Solutions Architect' },
      { label: 'Unternehmen', value: 'GSVI Gregor & Strozik Visual Identity, Bochum' },
      { label: 'Standort', value: 'Schwerte an der Ruhr' },
      { label: 'Interessen', value: 'Boxen, Muay Thai, Fitness, Schwimmen' },
    ],
  },

  experience: {
    heading: 'Berufserfahrung',
    /** Taken from LinkedIn. */
    stations: [
      { period: 'Seit 2024', role: 'Digital Solutions Architect', organisation: 'GSVI Gregor & Strozik Visual Identity', place: 'Bochum' },
      { period: '2023–2024', role: 'Full-Stack Developer', organisation: 'Flixcheck', place: 'Essen' },
      { period: '2022–2023', role: 'Full Stack Engineer', organisation: 'Pflegia', place: 'Berlin, remote' },
      { period: '2021–2022', role: 'Software-Entwickler', organisation: 'adesso SE', place: 'Dortmund' },
      { period: '2020–2021', role: 'Full-Stack Developer', organisation: 'newcubator GmbH', place: 'Dortmund' },
      { period: '2019–2020', role: 'Full-Stack-Entwickler', organisation: 'Global IoT GmbH', place: '' },
      { period: '2014–2019', role: 'Full-Stack-Entwickler', organisation: 'blueBOX GmbH', place: 'Castrop-Rauxel' },
    ] satisfies Station[] as Station[],
    educationLabel: 'Ausbildung',
    education: { period: '2014–2017', role: 'Computer Science Expert, Software Development', organisation: 'Robert-Bosch-Berufskolleg', place: 'Dortmund' } satisfies Station as Station,
  },

  contact: {
    heading: 'Kontakt',
    invitation: 'Projektanfragen, Stellenangebote und fachliche Fragen beantworte ich persönlich.',
    subject: 'Anfrage über die Website',
  },

  legal: {
    imprint: '/impressum/',
    privacy: '/datenschutz/',
    /** Required in the imprint: a postal address where you can be served. */
    street: 'Märkische Straße 57' as Text,
    city: '58239' as Text,
    /** Where the site is hosted; named in the privacy notice. */
    host: 'Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, USA' as Text,
    photographer: todo('Name der Fotografin oder des Fotografen') as Text,
    updated: 'November 2026',
  },
};

export type Site = typeof site;
