// A React remote: its exposes are React components, wrapped by @qatjs/bridge-react and built with
// this remote's own React. A Qat shell gets each as a Custom Element: <widgets-rating>.
export default {
  name: 'widgets',
  framework: 'react',
  exposes: { './Rating': { file: './src/Rating.jsx', props: ['value', 'max'], events: ['rate'] } },
}
