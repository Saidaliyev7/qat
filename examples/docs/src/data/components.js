// qat/ui's pages (/ui/<folder>): one per folder of the set — what `qatjs add <folder>` copies — in the
// sidebar's order, with the components each one holds (the palette finds them by name). The key
// maps are in plugins/ui-keys.js (read at build only), the props and events of each component
// come from @qatjs/ui's custom-elements.json and the live example from src/ui-examples/<folder>.qx
// (plugins/docs.js, `~docs/ui/<folder>`).

/** @typedef {{ slug: string, name: string, tag: string }} UIPage */

/** @type {UIPage[]} */
export const COMPONENTS = [
  { slug: 'button', name: 'Button', tag: 'Button' },
  { slug: 'link', name: 'Link', tag: 'Link' },
  { slug: 'segmented', name: 'Segmented control', tag: 'Segmented' },
  { slug: 'toggle', name: 'Toggle', tag: 'Toggle' },
  { slug: 'input', name: 'Text fields', tag: 'Field TextField TextArea NumberField PasswordField SearchField' },
  { slug: 'checkbox', name: 'Checkbox and radio', tag: 'Checkbox RadioGroup' },
  { slug: 'form', name: 'Form and field', tag: 'Form Field' },
  { slug: 'select', name: 'Select', tag: 'Select' },
  { slug: 'combobox', name: 'Combobox', tag: 'Combobox' },
  { slug: 'listbox', name: 'Listbox', tag: 'Listbox' },
  { slug: 'menu', name: 'Menu', tag: 'Menu ContextMenu' },
  { slug: 'dialog', name: 'Dialog and confirm', tag: 'Dialog Confirm' },
  { slug: 'popover', name: 'Popover', tag: 'Popover' },
  { slug: 'tooltip', name: 'Tooltip', tag: 'Tooltip' },
  { slug: 'toast', name: 'Toast', tag: 'Toaster toast' },
  { slug: 'command', name: 'Command palette', tag: 'CommandPalette' },
  { slug: 'tabs', name: 'Tabs', tag: 'Tabs' },
  { slug: 'breadcrumb', name: 'Breadcrumb', tag: 'Breadcrumb' },
  { slug: 'pagination', name: 'Pagination', tag: 'Pagination' },
  { slug: 'shell', name: 'Top bar and sidebar', tag: 'TopBar Sidebar' },
  { slug: 'stepper', name: 'Stepper', tag: 'Stepper' },
  { slug: 'table', name: 'Table', tag: 'Table' },
  { slug: 'grid', name: 'Data grid', tag: 'DataGrid' },
  { slug: 'list', name: 'List', tag: 'List DescriptionList' },
  { slug: 'disclosure', name: 'Accordion, tree, disclosure', tag: 'Accordion Tree Disclosure' },
  { slug: 'calendar', name: 'Calendar', tag: 'Calendar' },
  { slug: 'date', name: 'Date and time', tag: 'DatePicker DateRangePicker TimePicker RelativeTime' },
  { slug: 'week', name: 'Week view', tag: 'WeekView' },
  { slug: 'otp', name: 'One-time code', tag: 'OtpField' },
  { slug: 'chips', name: 'Chips input', tag: 'ChipsInput' },
  { slug: 'color', name: 'Colour field', tag: 'ColorField' },
  { slug: 'slider', name: 'Slider and rating', tag: 'Slider RangeSlider Rating' },
  { slug: 'upload', name: 'File upload', tag: 'FileUpload' },
  { slug: 'vault', name: 'Vault unlock and recovery code', tag: 'VaultUnlock RecoveryCode' },
  { slug: 'badge', name: 'Badge', tag: 'Badge' },
  { slug: 'avatar', name: 'Avatar', tag: 'Avatar AvatarGroup' },
  { slug: 'progress', name: 'Progress', tag: 'Progress ProgressCircle' },
  { slug: 'skeleton', name: 'Skeleton', tag: 'Skeleton' },
  { slug: 'card', name: 'Card', tag: 'Card' },
  { slug: 'kpi', name: 'KPI', tag: 'Kpi' },
  { slug: 'timeline', name: 'Timeline', tag: 'Timeline' },
  { slug: 'empty', name: 'Empty state', tag: 'EmptyState' },
  { slug: 'banner', name: 'Banner and callout', tag: 'Banner Callout' },
  { slug: 'kbd', name: 'Keyboard keys', tag: 'Kbd' },
  { slug: 'framework', name: 'What the framework does', tag: 'LoadState ErrorFallback IslandMarker Inspector' },
]
