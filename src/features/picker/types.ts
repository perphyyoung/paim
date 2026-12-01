export type PickerLayout = "tiles" | "rows";

export interface PickerTab {
  key: string;
  label: string;
  layout: PickerLayout;
  searchPlaceholder: string;
  sortOptions: PickerSortOption[];
}

export interface PickerSortOption {
  value: string;
  label: string;
}

export interface PickerView {
  id: string;
  ariaLabel: string;
  title?: string;
  subtitle?: string;
  fileName?: string;
  thumbUrl?: string;
  thumbAlt?: string;
}
