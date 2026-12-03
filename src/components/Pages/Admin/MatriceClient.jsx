import { useState } from 'react';
import { Store, Shirt, Landmark, Megaphone, Target } from 'lucide-react';

// Matrice des marques à conquérir, par typologie de client. Liste Biz Dev 26/27 (validée Romain).
const TYPOS = [
  {
    key: 'distrib', label: 'Distributeurs', color: '#06b6d4', Icon: Store, desc: 'Enseignes & retail',
    brands: ['11teamsports', 'Back Market', 'Basic-Fit', 'Boulanger', 'Fitness Park', 'Intermarché', 'JD Sports', 'Pro:Direct', 'Running Conseil', 'Tennis Pro / Bandeja Padel', 'Unisport', 'Zara'],
  },
  {
    key: 'equip', label: 'Équipementiers', color: '#e63946', Icon: Shirt, desc: 'Marques de sport & matériel',
    brands: ['adidas Teamwear', 'Arena', 'Brooks', 'Canyon', 'Capelli', 'Garmin', 'Hoka', 'JAKO', 'Julbo', 'Kailas Fuga', 'Merrell', 'Millet', 'Mount to Coast', 'Musto', 'Nike', 'Reebok', 'Reusch', 'Salomon', 'Skechers', 'Sokito', 'Speedo', 'Technogym', 'Tecnifibre', 'The North Face', 'Un Bon Maillot', 'Van Rysel'],
  },
  {
    key: 'instit', label: 'Institutions', color: '#f39c12', Icon: Landmark, desc: 'Fédérations, clubs, événements',
    brands: ['AS Cannes', 'FC Annecy', 'FDJ United', 'FFA', 'FFT', 'France Galop', 'France Montagnes', 'Paris Saint-Germain'],
  },
  {
    key: 'annonc', label: 'Annonceurs', color: '#8b5cf6', Icon: Megaphone, desc: 'Marques non-endémiques',
    brands: ['Airbnb', 'Allianz', 'Alpine', 'AMEX', 'Andros Sport', 'B&B Hotels', 'Bitpanda', 'Braun', 'Charal', 'Danone', 'DAZN', 'Devialet', 'Engie', 'Evian', 'Google Pixel', 'Groupama', 'Holy', 'Hyundai', 'JOLT', 'Kia', 'La Voix du Nord', 'Lavazza', 'Lucca', 'MAIF', "McDonald's", 'Monster', 'MSC Croisières', 'Panini', 'Red Bull', 'Revolut', 'Rolex', 'Tissot', 'TikTok', 'Topps', 'Tudor', 'Unibet', 'Vitamin Well', 'Xbox'],
  },
];

// Domaine officiel par marque, pour afficher le vrai logo (Clearbit). Repli monogramme sinon.
const DOMAINS = {
  '11teamsports': '11teamsports.com', 'back market': 'backmarket.com', 'basic-fit': 'basic-fit.com', 'boulanger': 'boulanger.com',
  'fitness park': 'fitnesspark.fr', 'intermarché': 'intermarche.com', 'jd sports': 'jdsports.fr', 'pro:direct': 'prodirectsport.com',
  'running conseil': 'runningconseil.com', 'unisport': 'unisportstore.com', 'zara': 'zara.com',
  'adidas teamwear': 'adidas.com', 'arena': 'arenawaterinstinct.com', 'brooks': 'brooksrunning.com', 'canyon': 'canyon.com',
  'capelli': 'capellisport.com', 'garmin': 'garmin.com', 'hoka': 'hoka.com', 'jako': 'jako.de', 'julbo': 'julbo.com',
  'merrell': 'merrell.com', 'millet': 'millet.fr', 'musto': 'musto.com', 'nike': 'nike.com', 'reebok': 'reebok.com',
  'reusch': 'reusch.com', 'salomon': 'salomon.com', 'skechers': 'skechers.com', 'sokito': 'sokito.com', 'speedo': 'speedo.com',
  'technogym': 'technogym.com', 'tecnifibre': 'tecnifibre.com', 'the north face': 'thenorthface.com', 'van rysel': 'decathlon.com',
  'as cannes': 'ascannesfootball.fr', 'fc annecy': 'fcannecy.fr', 'fdj united': 'groupama-fdj.com', 'ffa': 'athle.fr', 'fft': 'fft.fr',
  'france galop': 'france-galop.com', 'france montagnes': 'france-montagnes.com', 'paris saint-germain': 'psg.fr',
  'airbnb': 'airbnb.com', 'allianz': 'allianz.com', 'alpine': 'alpinecars.com', 'amex': 'americanexpress.com', 'andros sport': 'andros.fr',
  'b&b hotels': 'hotel-bb.com', 'bitpanda': 'bitpanda.com', 'braun': 'braun.com', 'charal': 'charal.fr', 'danone': 'danone.com',
  'dazn': 'dazn.com', 'devialet': 'devialet.com', 'engie': 'engie.com', 'evian': 'evian.com', 'google pixel': 'google.com',
  'groupama': 'groupama.fr', 'holy': 'weareholy.com', 'hyundai': 'hyundai.com', 'kia': 'kia.com', 'la voix du nord': 'lavoixdunord.fr',
  'lavazza': 'lavazza.com', 'lucca': 'lucca.fr', 'maif': 'maif.fr', "mcdonald's": 'mcdonalds.fr', 'monster': 'monsterenergy.com',
  'msc croisières': 'msccroisieres.fr', 'panini': 'paninigroup.com', 'red bull': 'redbull.com', 'revolut': 'revolut.com',
  'rolex': 'rolex.com', 'tissot': 'tissotwatches.com', 'tiktok': 'tiktok.com', 'topps': 'topps.com', 'tudor': 'tudorwatch.com',
  'unibet': 'unibet.fr', 'vitamin well': 'vitaminwell.com', 'xbox': 'xbox.com',
};

function Logo({ brand, color }) {
  const [err, setErr] = useState(false);
  const d = DOMAINS[brand.toLowerCase()];
  const L = brand.trim().charAt(0).toUpperCase();
  if (err || !d) {
    return <span className="w-4 h-4 rounded-full shrink-0 flex items-center justify-center text-[8px] font-black" style={{ backgroundColor: `${color}33`, color }}>{L}</span>;
  }
  return <span className="w-4 h-4 rounded-[4px] bg-white shrink-0 flex items-center justify-center overflow-hidden" style={{ padding: 1 }}>
    <img src={`https://logo.clearbit.com/${d}`} alt="" className="max-w-full max-h-full object-contain" loading="lazy" onError={() => setErr(true)} />
  </span>;
}

export default function MatriceClient() {
  const total = TYPOS.reduce((s, t) => s + t.brands.length, 0);
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#8b5cf6]/15 flex items-center justify-center"><Target size={20} className="text-[#8b5cf6]" /></div>
        <div>
          <h2 className="text-xl font-extrabold italic text-white">Matrice client : marques à conquérir</h2>
          <p className="text-[#888] text-sm">{total} marques cibles, réparties par typologie</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {TYPOS.map(t => {
          const Icon = t.Icon;
          return (
            <div key={t.key} className="bg-[#141414] border rounded-2xl overflow-hidden" style={{ borderColor: `${t.color}44` }}>
              <div className="px-4 py-3 flex items-center gap-3" style={{ backgroundColor: `${t.color}14`, borderBottom: `1px solid ${t.color}33` }}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${t.color}22` }}><Icon size={17} style={{ color: t.color }} /></div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold italic uppercase tracking-tight text-white">{t.label}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: `${t.color}22`, color: t.color }}>{t.brands.length}</span>
                  </div>
                  <p className="text-[10px] text-[#777]">{t.desc}</p>
                </div>
              </div>
              <div className="p-3 flex flex-wrap gap-2">
                {t.brands.map(b => (
                  <span key={b} className="inline-flex items-center gap-1.5 text-xs font-bold text-[#ddd] bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 hover:border-[#3a3a3a] transition-colors">
                    <Logo brand={b} color={t.color} />{b}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[10px] text-[#666]">Cibles de conquête Biz Dev, exercice 26/27. Typologies : distributeurs, équipementiers, institutions, annonceurs.</p>
    </div>
  );
}
