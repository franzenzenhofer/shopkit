const MAX_ADDRESS_LENGTH = 254;
/** One plain address: no whitespace (so no CR/LF), no list or display-name syntax, one "@", a dotted domain. */
const ADDRESS = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\.]{2,}$/;

/** True for one plain address like `anna@example.org` (no display name, list, comment or line break). */
export const isValidEmail = (address: string): boolean => address.length <= MAX_ADDRESS_LENGTH && ADDRESS.test(address);

/** The part after the last "@", lower-cased, or "" when there is none. */
export const domainOf = (address: string): string => {
  const at = address.lastIndexOf("@");
  return at < 0 ? "" : address.slice(at + 1).toLowerCase();
};

/** The part before the last "@", lower-cased (the whole text when there is no "@"). */
export const localPartOf = (address: string): string => {
  const at = address.lastIndexOf("@");
  return (at < 0 ? address : address.slice(0, at)).toLowerCase();
};

/** Parses a comma separated domain list ("example.org, @shop.example") into lower-case domains. */
export const parseDomainList = (value: string | undefined): readonly string[] =>
  (value ?? "").split(",").map((part) => part.trim().toLowerCase().replace(/^@/, "")).filter((part) => part !== "");

/** True when the address belongs exactly to one of the domains (subdomains do not count). */
export const isInternal = (address: string, domains: readonly string[]): boolean =>
  domains.map((domain) => domain.toLowerCase()).includes(domainOf(address));
