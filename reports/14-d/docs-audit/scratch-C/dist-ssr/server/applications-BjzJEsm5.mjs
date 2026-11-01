let filed = 0;
const applications = {
	/** file one: where its receipt is (its reference number first) */
	add: async ({ name, permit, age }) => `/apply/done?${new URLSearchParams({
		id: String(++filed),
		name,
		permit,
		age
	})}`,
	/** the receipt a URL describes */
	get: (query) => query.get("id") ? {
		name: query.get("name"),
		permit: query.get("permit"),
		age: Number(query.get("age"))
	} : null
};
export { applications as t };
