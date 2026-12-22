export interface NavItem {
  label: string;
  href: string;
}

export interface SolutionCardItem {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  description: string;
  href: string;
  icon: string;
  accentColor: 'pink' | 'violet' | 'indigo' | 'blue';
}

export const SITE_CONFIG = {
  brandName: 'Opticore AI',
  siteUrl: 'https://www.opticoreai.com.br',
  locale: 'pt_BR',
  lang: 'pt-BR',
  tagline: 'Tecnologia e Automação Inteligente para Empresas',
  logoLight: '/images/logo-opticore-branca.png',
  logoDark: '/images/logo-opticore-preta.png',
  email: 'contato@opticoreai.com.br',
  city: 'Minas Gerais — Brasil',
  whatsapp: {
    display: '(11) 5192-7579',
    international: '+55 11 5192-7579',
    numberDigits: '551151927579',
    url: 'https://wa.me/551151927579',
    urlWithGreeting:
      'https://wa.me/551151927579?text=Ol%C3%A1%2C%20vim%20pelo%20site%20da%20Opticore%20AI%20e%20quero%20conversar%20sobre%20minha%20opera%C3%A7%C3%A3o.',
    urlAutomacao: 'https://wa.me/551151927579?text=' + encodeURIComponent('Olá! Quero conversar sobre a automação de um processo da minha empresa.'),
    urlSites: 'https://wa.me/551151927579?text=' + encodeURIComponent('Olá! Quero conversar sobre a criação do meu site.'),
    urlPortal: 'https://wa.me/551151927579?text=' + encodeURIComponent('Olá! Quero conhecer o Portal Opticore e a conexão à API oficial do WhatsApp.'),
    ariaLabel: 'Falar com a Opticore AI pelo WhatsApp (11) 5192-7579',
    ctaLabel: 'Falar pelo WhatsApp',
  },
  portal: {
    clientAreaUrl: 'https://opticoreai.com.br/portal/cliente/',
    clientAreaLabel: 'Área do Cliente',
    whatsappApiProductUrl: 'https://opticoreai.com.br/portal/cliente/api-oficial-meta/',
    whatsappApiProductLabel: 'Acessar o Portal Opticore',
  },
} as const;

export const MAIN_NAV: NavItem[] = [
  { label: 'Início', href: '/' },
  { label: 'Soluções', href: '/solucoes.html' },
  { label: 'Como Trabalhamos', href: '/como-trabalhamos.html' },
  { label: 'Sobre', href: '/sobre.html' },
  { label: 'Contato', href: '/contato.html' },
];

export const INSTITUTIONAL_LINKS: NavItem[] = [
  { label: 'Início', href: '/' },
  { label: 'Soluções para Empresas', href: '/solucoes.html' },
  { label: 'Como Trabalhamos', href: '/como-trabalhamos.html' },
  { label: 'Diagnóstico Operacional', href: '/diagnostico-operacional-com-ia.html' },
  { label: 'Sobre a Opticore AI', href: '/sobre.html' },
  { label: 'Contato', href: '/contato.html' },
];

export const COMMERCIAL_SOLUTIONS: SolutionCardItem[] = [
  {
    id: 'sites',
    eyebrow: 'Presença Digital & Conversão',
    title: 'Crie seu site',
    subtitle: 'UX estruturada e SEO técnico',
    description:
      'Sites institucionais e landing pages comerciais com design responsivo, alta legibilidade, SEO técnico e integração direta com o WhatsApp.',
    href: '/criacao-de-sites-e-landing-pages.html',
    icon: 'web',
    accentColor: 'pink',
  },
  {
    id: 'whatsapp-ia',
    eyebrow: 'Meta & WhatsApp Business',
    title: 'Atendimento WhatsApp com IA',
    subtitle: 'Triagem e apoio ao time',
    description:
      'Organize o atendimento no WhatsApp com recepção estruturada, triagem inicial assistida por IA e encaminhamento claro para supervisão humana.',
    href: '/atendimento-whatsapp-ia.html',
    icon: 'support_agent',
    accentColor: 'violet',
  },
  {
    id: 'api-whatsapp',
    eyebrow: 'Meta & WhatsApp Business',
    title: 'Portal Opticore — API Oficial do WhatsApp',
    subtitle: 'Governança e conformidade',
    description:
      'Conecte o número empresarial à WhatsApp Business Platform com governança operacional, análise de coexistência e controle humano.',
    href: '/api-oficial-whatsapp.html',
    icon: 'verified_user',
    accentColor: 'blue',
  },
  {
    id: 'automacao',
    eyebrow: 'Operações & Processos',
    title: 'Automação de Processos Empresariais',
    subtitle: 'Menos atrito operacional',
    description:
      'Reduza tarefas manuais repetitivas integrando rotinas e sistemas da empresa com regras claras, rastreabilidade e controle humano.',
    href: '/automacao-processos-empresariais.html',
    icon: 'account_tree',
    accentColor: 'indigo',
  },
  {
    id: 'leads',
    eyebrow: 'Operações & Comercial',
    title: 'Qualificação de Leads',
    subtitle: 'Triagem e prioridade',
    description:
      'Estruture a recepção e a qualificação de oportunidades comerciais para que o time de vendas priorize contatos com contexto completo.',
    href: '/qualificacao-de-leads.html',
    icon: 'filter_alt',
    accentColor: 'pink',
  },
  {
    id: 'marketing',
    eyebrow: 'Marketing & Conteúdo',
    title: 'OptiFlow — Em breve',
    subtitle: 'Em desenvolvimento',
    description:
      'Plataforma de gestão de redes sociais em desenvolvimento, sem data de lançamento anunciada.',
    href: '/marketing-e-automacao-de-publicacoes.html',
    icon: 'campaign',
    accentColor: 'violet',
  },
];

export const LEGAL_LINKS: NavItem[] = [
  { label: 'Política de Privacidade', href: '/privacy.html' },
  { label: 'Termos de Serviço', href: '/terms.html' },
];
