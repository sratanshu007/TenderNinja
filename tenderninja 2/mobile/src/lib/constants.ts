import type { TKey } from './i18n';

export const STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
export const FIRM_TYPES = ['proprietorship', 'partnership', 'llp', 'pvt_ltd', 'public_ltd', 'opc', 'trust_society', 'other'] as const;
export const MSME_CATS = ['micro', 'small', 'medium'] as const;
export const OWNER_CATS = ['general', 'sc', 'st', 'women', 'sc_women', 'st_women'] as const;
export const BIZ_TYPES = ['manufacturer', 'oem', 'reseller', 'trader', 'service', 'contractor'] as const;
export const CERTS = ['ISO 9001', 'ISO 14001', 'ISO 45001', 'ISO 27001', 'BIS', 'NSIC', 'ZED', 'CE', 'FSSAI', 'MSME Udyam', 'Startup India'];
export const DOC_TYPES = ['gst', 'pan', 'udyam', 'iso', 'bis', 'nsic', 'itr', 'ca_cert', 'oem_auth', 'dsc', 'trade_license', 'epf', 'esic', 'other'] as const;

export const k = (s: string) => s as TKey;
