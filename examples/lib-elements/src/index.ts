// The library's entry: the components for Qat apps, and the Custom Elements for everyone else
// (counter.qx and rating.qx define theirs where they are declared; the tag list's is here).
import { define } from '@qatjs/core/element'
import TagList from './tag-list.qx'

export { default as Counter } from './counter.qx'
export { Rating } from './rating.qx'
export { TagList }
export { Panel } from './panel.qx'

define('qat-tag-list', TagList)
