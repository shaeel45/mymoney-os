/** Bank and wallet apps whose notification text the parser knows. */
export interface CaptureSource {
  id: string;
  name: string;
  packages: readonly string[];
}

export const CAPTURE_SOURCES: readonly CaptureSource[] = [
  { id: 'NAYAPAY', name: 'NayaPay', packages: ['com.nayapay.app', 'com.nayapay', 'com.nayapay.android', 'pk.com.nayapay'] },
  {
    id: 'UBL_DIGITAL',
    name: 'UBL Digital',
    packages: [ 'app.com.brd' , 'com.ubl.digital', 'com.ubl.digitalbanking', 'com.ubl.mobilebanking', 'com.ubl.mobile', 'pk.com.ubl.digital'],
  },
  {
    id: 'EASYPAISA',
    name: 'Easypaisa',
    packages: ['pk.com.telenor.phoenix', 'com.easypaisa', 'com.easypaisa.mobile', 'pk.com.easypaisa', 'com.telenor.easypaisa'],
  },
  {
    id: 'HABIB_METRO',
    name: 'Habib Metro',
    packages: ['com.avanza.ambitwizhmb' , 'com.habibmetro', 'com.habibmetro.mobilebanking', 'pk.com.habibmetro', 'pk.com.habibmetro.mobilebanking'],
  },
  { id: 'RAQAMI', name: 'Raqami Digital', packages: ['com.raqamidigital.cbt'] },
  {
    id: 'SMS',
    name: 'Messages',
    packages: [
      'com.google.android.apps.messaging',
      'com.samsung.android.messaging',
      'com.android.messaging',
      'com.android.mms',
      'com.textra',
    ],
  },
];

const BY_PACKAGE = new Map(CAPTURE_SOURCES.flatMap((source) => source.packages.map((pkg) => [pkg, source] as const)));

export const sourceForPackage = (packageName: string): CaptureSource | null => BY_PACKAGE.get(packageName) ?? null;

export const knownPackages = (): string[] => [...BY_PACKAGE.keys()];
