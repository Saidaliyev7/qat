# State flow of react-checkout

7 components, 1 Contexts, 0 store slices. Proposals: 0 (0 safe: `qat migrate --apply-map`).


```mermaid
graph LR
  src_theme_js_ThemeContext{{"ThemeContext"}}
  src_App_jsx_App["App"]
  src_App_jsx_App -- provides --> src_theme_js_ThemeContext
  src_pages_Checkout_jsx_Checkout["Checkout"]
  src_theme_js_ThemeContext -. reads .-> src_pages_Checkout_jsx_Checkout
```

