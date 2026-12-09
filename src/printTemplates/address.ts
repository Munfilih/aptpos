import type { PrintDocumentData } from './types';

type CompanyAddressData = Pick<
  PrintDocumentData,
  | 'companyAddress'
  | 'companyBuildingNo'
  | 'companyAdditionalNo'
  | 'companyStreetName'
  | 'companyDistrict'
  | 'companyCity'
  | 'companyStateProvince'
  | 'companyPostalCode'
  | 'companyCountry'
>;

export function getCompanyAddressLines(data: CompanyAddressData): string[] {
  const baseAddress = data.companyAddress?.trim() || '';
  const baseAddressLower = baseAddress.toLowerCase();
  const includePart = (value: string | undefined) => {
    const normalized = value?.trim();
    return normalized && !baseAddressLower.includes(normalized.toLowerCase()) ? normalized : '';
  };
  const lines = [
    [
      baseAddress,
      includePart(data.companyBuildingNo),
      includePart(data.companyAdditionalNo),
      includePart(data.companyStreetName),
    ],
    [includePart(data.companyDistrict), includePart(data.companyCity), includePart(data.companyStateProvince)],
    [includePart(data.companyPostalCode), includePart(data.companyCountry)],
  ];

  return lines
    .map((parts) => parts.filter(Boolean).join(', '))
    .filter(Boolean);
}

export function buildFullCompanyAddress(data: CompanyAddressData): string {
  return getCompanyAddressLines(data).join(', ');
}
