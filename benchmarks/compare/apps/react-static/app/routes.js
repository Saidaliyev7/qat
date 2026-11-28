import { index, layout, route } from '@react-router/dev/routes'

export default [layout('./Shell.jsx', [index('./pages/Catalog.jsx'), route('item/:id', './pages/Item.jsx'), route('order', './pages/Order.jsx'), route('*', './pages/Missing.jsx')])]
