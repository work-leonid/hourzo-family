const state = {
  who: [],
  big: false,
  free: 0,
  compare: null,
  variant: "",
  hideRepeats: false,
  onlyImportant: false,
  printing: false,
  plans: [],
  view: globalThis.planimo?.prefs.view ?? 0,
  start: 5,
  count: 3,
  focus: false,
  rows: [],
  drag: null,
  pinned: false,
};

export function mobileKey(year) {
  return (globalThis.planimo?.viewKey ?? "family.mobile") + "." + year;
}
export { state };
