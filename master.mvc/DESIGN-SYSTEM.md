# Nabda Design System

This is the mandatory reference for future UI changes. Reuse the shared tokens in
`wwwroot/css/shared/nabda-design-system.css` and the existing theme toggle.
Keep page-specific artwork and interaction behavior in their owning components.

## Color

| Token | Light | Dark |
| --- | --- | --- |
| Page | #F0F8F9 | #0B1924 |
| Card | #FFFFFF | #152F3D |
| Secondary surface | #E2F2F3 | #102530 |
| Primary | #078B95 | #40C4CD |
| Primary hover | #066D76 | #65D5DC |
| Filled action | #94D5D6 | #94D5D6 |
| Filled action hover | #7BC6C8 | #7BC6C8 |
| Filled action text | #123344 | #123344 |
| Heading | #123344 | #F1F7FA |
| Body | #344E5C | #D5E4EA |
| Secondary text | #647C87 | #A8BEC9 |
| Border | #D5E5E8 | #294653 |

Success #16A34A, warning #D97706, error #DC2626 and information #2563EB
identify status. Use the paired status ink and surface tokens for readable badges.
Use the action and on-action tokens for filled controls. Maintain visible focus.
Do not recolor photographs, logos, charts' data series or medical artwork.

## Spacing and layout

Use 4, 8, 12, 16, 24, 32, 48, 64 and 80px tokens. Desktop page padding is
32px, homepage section spacing 80px, internal section spacing 64px, heading
spacing 32px, card gap/padding 24px, modal padding 24px and button gap 12px.
On mobile use 16px page padding, 40px homepage spacing, 32px internal spacing,
24px heading spacing, 16px card gap/padding and modal padding, and 8px button gap.
Form gaps are 16px, label gaps 8px, icon gaps 8px and table cells 12px by 16px.
Center public content up to 1440px, respect existing sidebars, use responsive
grids and logical properties for RTL, align card actions within rows.

## Typography and components

Keep the existing Nabda typefaces. Hero headings are 48–56px desktop and
32–36px mobile. Page headings are 36px/28px, section headings 32px/24px,
card headings 20px, subheadings 18px, body 16px with 1.6 line height,
secondary text 14px and small labels 12px. Buttons use 14–16px text.
Controls use a 10px radius and at least 44px height, with 20px horizontal
padding. Cards use 16px radius, subtle borders and shadows. Modals use
20px radius and fit the viewport. Reuse existing icons at 16, 20, 24px,
or 32px for services. Use responsive table containers, semantic status
badges and visible hover, focus and disabled states.

## Integration and protection

The shared Razor theme head restores the saved theme before painting. Use
semantic tokens for new styles and avoid competing overrides. Retain the
existing navigation, section order, workflows and hero animation. The
assistant keeps its existing layout and controls. PDF and print output
remain light and print-friendly. Do not introduce external UI libraries.
Validate both themes, Arabic and English, and desktop, tablet and mobile.

## View Details pattern

Use the Nursing Visit Details presentation for all record details in the patient,
doctor, nurse, pharmacy, and admin cycles. Keep the dialog shell in Razor; JavaScript
may populate fields, status, and actions from the existing record. Use the shared
`_ViewDetailsTemplate.cshtml` for compact table details, and the `nb-details` class
and `view-details.css` for other record details. A standalone details page uses the
same header, section, grid, field, badge, and action styles without becoming a dialog.

Dialogs are at most 800px wide except for tables or complex reports, with a 20px
radius and 24px padding (16px on mobile). Keep the header and action footer reachable
while content scrolls. Each section has 16px spacing and padding, a 12px radius,
and a subtle background. Information grids use two columns with a 24px gap,
collapsing to one column with a 16px gap on mobile. Labels sit 8px above values.
Use full-width fields for descriptions, addresses, and notes. Buttons have a 12px
gap, a 10px radius, and a minimum height of 44px.

Place the status badge in the header's right-side slot in both languages, with the
close control in its own slot. Keep the title text direction tied to the page locale.
Use the shared SVG detail and section icons so their shape and theme colors remain
consistent across all detail interfaces.

Use `--nb-detail-surface`, `--nb-detail-section`, `--nb-detail-heading`,
`--nb-detail-muted`, `--nb-detail-border`, and `--nb-detail-accent` from the shared
stylesheet. Their light values are #FFFFFF, #F0F8F9, #123344, #647C87, #D5E5E8,
and #078B95. Their dark values are #152F3D, #102530, #F1F7FA, #A8BEC9,
#294653, and #40C4CD. Preserve existing conditional fields, actions, permissions,
confirmations, routes, and payment behavior.
