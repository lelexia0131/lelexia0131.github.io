// CSS minification may convert milliseconds to fractional seconds.
export function duration(name: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--motion-" + name).trim();
  return parseFloat(value) * (value.endsWith("ms") ? 1 : 1000);
}
