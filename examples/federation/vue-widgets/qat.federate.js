// A Vue remote that qat builds: each expose is the component behind @qatjs/bridge-vue's adapter, and
// Vue is built once into assets/shared/ as a singleton, so a shell with several Vue remotes loads
// one Vue. The props and events come from the component (defineProps, defineEmits). A Qat shell
// gets <vuewidgets-stars>.
export default {
  name: 'vuewidgets',
  framework: 'vue',
  exposes: { './Stars': './src/stars.vue' },
}
