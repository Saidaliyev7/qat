// A webpack 5 config as a React team writes it (written for qatjs migrate --config's coverage test:
// the sections a real one has — entry, output, aliases, loaders, DefinePlugin, a dev proxy,
// Module Federation, splitChunks — and two things Qat has no answer for).
const path = require('path')
const webpack = require('webpack')
const HtmlWebpackPlugin = require('html-webpack-plugin')
const MiniCssExtractPlugin = require('mini-css-extract-plugin')
const CopyWebpackPlugin = require('copy-webpack-plugin')
const ForkTsCheckerWebpackPlugin = require('fork-ts-checker-webpack-plugin')
const { BundleAnalyzerPlugin } = require('webpack-bundle-analyzer')
const { ModuleFederationPlugin } = require('webpack').container
const SentryWebpackPlugin = require('@sentry/webpack-plugin')

const isProd = process.env.NODE_ENV === 'production'

module.exports = {
  mode: isProd ? 'production' : 'development',
  entry: './src/index.jsx',
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: isProd ? '[name].[contenthash:8].js' : '[name].js',
    chunkFilename: '[name].[contenthash:8].chunk.js',
    publicPath: '/',
    clean: true,
  },
  devtool: isProd ? 'source-map' : 'eval-cheap-module-source-map',
  resolve: {
    extensions: ['.js', '.jsx', '.ts', '.tsx'],
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@components': path.resolve(__dirname, 'src/components'),
    },
  },
  module: {
    rules: [
      { test: /\.[jt]sx?$/, exclude: /node_modules/, use: 'babel-loader' },
      {
        test: /\.css$/,
        use: [isProd ? MiniCssExtractPlugin.loader : 'style-loader', 'css-loader', 'postcss-loader'],
      },
      {
        test: /\.s[ac]ss$/,
        use: [isProd ? MiniCssExtractPlugin.loader : 'style-loader', 'css-loader', 'sass-loader'],
      },
      { test: /\.(png|jpe?g|gif|webp|woff2?)$/, type: 'asset/resource' },
      { test: /\.svg$/, issuer: /\.[jt]sx?$/, use: ['@svgr/webpack'] },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({ template: './public/index.html', title: 'Dashboard' }),
    new MiniCssExtractPlugin({ filename: '[name].[contenthash:8].css' }),
    new webpack.DefinePlugin({
      'process.env.API_URL': JSON.stringify('https://api.example.com'),
      'process.env.NODE_ENV': JSON.stringify(isProd ? 'production' : 'development'),
      __APP_VERSION__: JSON.stringify('2.4.0'),
    }),
    new CopyWebpackPlugin({ patterns: [{ from: 'public/robots.txt' }] }),
    new ForkTsCheckerWebpackPlugin(),
    new ModuleFederationPlugin({
      name: 'dashboard',
      remotes: { reports: 'reports@https://reports.example.com/remoteEntry.js' },
      shared: { react: { singleton: true }, 'react-dom': { singleton: true }, 'date-fns': {} },
    }),
    process.env.ANALYZE && new BundleAnalyzerPlugin(),
    isProd && new SentryWebpackPlugin({ include: './dist', org: 'example', project: 'dashboard' }),
  ].filter(Boolean),
  optimization: {
    splitChunks: {
      chunks: 'all',
      cacheGroups: { vendor: { test: /[\\/]node_modules[\\/]/, name: 'vendors', chunks: 'all' } },
    },
    runtimeChunk: 'single',
  },
  devServer: {
    port: 3000,
    historyApiFallback: true,
    hot: true,
    static: { directory: path.join(__dirname, 'public') },
    proxy: [{ context: ['/api'], target: 'http://localhost:8080', changeOrigin: true }],
  },
  performance: { hints: isProd ? 'warning' : false, maxEntrypointSize: 512000 },
}
