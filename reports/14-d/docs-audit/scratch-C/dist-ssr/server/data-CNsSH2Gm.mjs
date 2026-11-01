const names = [
	"Ada Lovelace",
	"Grace Hopper",
	"Edsger Dijkstra",
	"Barbara Liskov",
	"Donald Knuth"
];
const count = (what) => ((globalThis.__calls ??= []).push(what), what);
const later = (v) => new Promise((r) => setTimeout(r, 20, v));
const users = () => (count("users"), names.map((name, id) => ({
	id,
	name
})));
const user = (id) => (count("user " + id), later({
	id: +id,
	name: names[id] ?? "Nobody",
	email: (names[id] ?? "nobody").split(" ")[0].toLowerCase() + "@example.org",
	joined: 1950 + 7 * +id
}));
const posts = (id) => (count("posts " + id), later([
	1,
	2,
	3
].map((n) => ({
	id: n,
	title: `Note ${n} by ${names[id] ?? "nobody"}`
}))));
const team = (id) => (count("team " + id), later({
	id: +id,
	title: "Team " + id,
	size: 3 + +id % 4
}));
export { users as i, team as n, user as r, posts as t };
