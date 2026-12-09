# Bootstrap MIT License

`bootstrap.min.css` in this folder is the official Bootstrap build, version
5.3.3, taken unchanged from the npm package `bootstrap@5.3.3` at
`dist/css/bootstrap.min.css` (sha256 `3c8f27e6009ccfd710a905e6dcf12d0ee3c6f2ac7da05b0572d3e0d12e736fc8`, 232803 bytes).

Source: https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css

License: MIT, https://github.com/twbs/bootstrap/blob/main/LICENSE

Copyright (c) 2011-2024 The Bootstrap Authors. The build header carries the same
notice. The full terms live at the URL above. In short:

- **Grant.** Permission is granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files, to deal in the Software
  without restriction, including the rights to use, copy, modify, merge, publish,
  distribute, sublicense, and sell copies of the Software.
- **Conditions.** The copyright notice and this permission notice must be included
  in all copies or substantial portions of the Software.
- **Warranty.** The Software is provided "as is", without warranty of any kind.

Writingway vendors the stylesheet locally (its script builds are fetched from the
same package) so the app keeps working offline, with the build header, and therefore
the notice, unchanged.

The CSS custom properties the file defines are the app's integration point: see the
Bootstrap bridge at the top of `src/styles.css`, which maps them onto the app's own
tokens rather than restyling the app from the outside.
