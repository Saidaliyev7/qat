// A second Vue remote: a component from a package, so its props and events are declared here (there
// is no source of it to read). Vue is the same singleton as vue-widgets': the page loads it once.
export default {
  name: 'vuedates',
  framework: 'vue',
  exposes: { './Picker': { file: './src/picker.js', props: ['modelValue', 'placeholder', 'timeConfig', 'autoApply'], events: ['update:modelValue'] } },
}
