import type { PlaceAddress } from '../client/placeAddress';
import { useTranslation } from '../i18n';
import './PlaceAddressFields.css';

/** Street, postal code and city, the same in every form that writes a Place. */
export function PlaceAddressFields({
  id,
  value,
  onChange,
  cities = [],
  disabled = false,
}: {
  id: string;
  value: PlaceAddress;
  onChange: (value: PlaceAddress) => void;
  /** Cities the couple already uses. */
  cities?: readonly string[];
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const field = (
    name: keyof PlaceAddress,
    label: string,
    maxLength: number,
  ) => (
    <div className="place-address-field">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <input
        id={`${id}-${name}`}
        type="text"
        value={value[name]}
        maxLength={maxLength}
        autoComplete="off"
        disabled={disabled}
        list={name === 'city' && cities.length ? `${id}-cities` : undefined}
        onChange={(event) => onChange({ ...value, [name]: event.target.value })}
      />
    </div>
  );
  return (
    <div className="place-address-fields">
      {field('street', t('m5s3.place.street'), 1000)}
      {field('postalCode', t('m5s3.place.postalCode'), 200)}
      {field('city', t('m5s3.place.city'), 200)}
      {cities.length ? (
        <datalist id={`${id}-cities`}>
          {cities.map((city) => (
            <option key={city} value={city} />
          ))}
        </datalist>
      ) : null}
    </div>
  );
}
