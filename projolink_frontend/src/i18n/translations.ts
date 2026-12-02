import { Language } from '../types';

// UI strings in English, French and Arabic.
export const TRANSLATIONS: Record<
  Language,
  {
    overview: string;
    rooms: string;
    alerts: string;
    history: string;
    statistics: string;
    manage: string;
    greetingPrefix: string;
    roomsNeedYou: string;
    allQuiet: string;
    roomsOnline: string;
    sessionsLive: string;
    avgRecovery: string;
    fixFirst: string;
    inSession: string;
  }
> = {
  EN: {
    overview: 'Overview',
    rooms: 'Rooms',
    alerts: 'Alerts',
    history: 'History',
    statistics: 'Statistics',
    manage: 'Manage',
    greetingPrefix: 'Good morning, Karim.',
    roomsNeedYou: 'rooms need you.',
    allQuiet: 'All 40 rooms are quiet and healthy.',
    roomsOnline: 'Rooms online',
    sessionsLive: 'Sessions live now',
    avgRecovery: 'Avg recovery time',
    fixFirst: 'Fix first',
    inSession: 'In session',
  },
  FR: {
    overview: 'Aperçu',
    rooms: 'Salles',
    alerts: 'Alertes',
    history: 'Historique',
    statistics: 'Statistiques',
    manage: 'Gestion',
    greetingPrefix: 'Bonjour, Karim.',
    roomsNeedYou: 'salles demandent attention.',
    allQuiet: 'Les 40 salles sont calmes et opérationnelles.',
    roomsOnline: 'Salles en ligne',
    sessionsLive: 'Sessions en cours',
    avgRecovery: 'Temps moyen de reprise',
    fixFirst: 'Réparer d’abord',
    inSession: 'En séance',
  },
  AR: {
    overview: 'نظرة عامة',
    rooms: 'القاعات',
    alerts: 'التنبيهات',
    history: 'السجل',
    statistics: 'الإحصائيات',
    manage: 'الإدارة',
    greetingPrefix: 'صباح الخير، كريم.',
    roomsNeedYou: 'قاعات تحتاج تدخلك.',
    allQuiet: 'جميع القاعات الأربعين تعمل بهدوء.',
    roomsOnline: 'القاعات المتصلة',
    sessionsLive: 'الجلسات النشطة الآن',
    avgRecovery: 'متوسط وقت الاستعادة',
    fixFirst: 'إصلاح أولاً',
    inSession: 'قيد العرض',
  },
};
