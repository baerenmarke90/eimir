/** The editable parts of a Place address; empty text means absent. */
export type PlaceAddress = { street: string; postalCode: string; city: string };

export const EMPTY_PLACE_ADDRESS: PlaceAddress = {
  street: '',
  postalCode: '',
  city: '',
};

type AddressSource = {
  address?: string | null;
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
};

/** Parts of a Place or lookup result; text without parts stays whole. */
export function placeAddressOf(source: AddressSource): PlaceAddress {
  if (source.street || source.postalCode || source.city)
    return {
      street: source.street ?? '',
      postalCode: source.postalCode ?? '',
      city: source.city ?? '',
    };
  return { ...EMPTY_PLACE_ADDRESS, street: source.address ?? '' };
}

/** The readable address, in the form the server composes it. */
export function composePlaceAddress(address: PlaceAddress): string | null {
  const [street, postalCode, city] = [
    address.street,
    address.postalCode,
    address.city,
  ].map((part) => part.trim());
  return (
    [street, [postalCode, city].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', ') || null
  );
}

export function samePlaceAddress(
  left: PlaceAddress,
  right: PlaceAddress,
): boolean {
  return (
    left.street.trim() === right.street.trim() &&
    left.postalCode.trim() === right.postalCode.trim() &&
    left.city.trim() === right.city.trim()
  );
}

/** Parts for a create request, which leaves absent fields out. */
export function placeAddressFields(address: PlaceAddress) {
  return {
    street: address.street.trim() || undefined,
    postalCode: address.postalCode.trim() || undefined,
    city: address.city.trim() || undefined,
  };
}
