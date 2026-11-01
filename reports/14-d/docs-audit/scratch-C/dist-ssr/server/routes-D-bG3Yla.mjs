import { d as router, n as layout, s as page } from "./server-DSWaogQ3.mjs";
import { i as routeLoad, r as route, t as app } from "./resume-DgvqZj0c.mjs";
import { t as applications } from "./applications-BjzJEsm5.mjs";
import { i as users, n as team, r as user } from "./data-CNsSH2Gm.mjs";
const size = (query) => ({ n: Math.min(Number(query.get("n") ?? 100), 1e4) });
var routes_default = app(router({
	"/": page(route(0, () => import("./feed-DPUT--j5.mjs")), {
		mode: "server",
		resume: ["#search"],
		load: routeLoad(0, ({ query }) => size(query), "/")
	}),
	"/plain": page(route(1, () => import("./feed-DPUT--j5.mjs")), {
		mode: "server",
		load: routeLoad(1, ({ query }) => size(query), "/plain")
	}),
	"/elements": page(route(2, () => import("./elements-B6DBADZc.mjs")), {
		load: routeLoad(2, void 0, "/elements"),
		mode: "server"
	}),
	"/stream": page(route(3, () => import("./stream-BKNQI7Ab.mjs")), {
		load: routeLoad(3, void 0, "/stream"),
		mode: "server"
	}),
	"/worker": page(route(4, () => import("./worker-CHvhgnWN.mjs")), {
		load: routeLoad(4, void 0, "/worker"),
		mode: "server"
	}),
	"/apply": page(route(5, () => import("./apply-phBXnO0Q.mjs")), {
		load: routeLoad(5, void 0, "/apply"),
		mode: "server"
	}),
	"/apply/done": page(route(6, () => import("./applied-C4l8ezX5.mjs")), {
		mode: "server",
		load: routeLoad(6, ({ query }) => applications.get(query), "/apply/done")
	}),
	"/users": layout(route(7, () => import("./users-Cfu-yy3s.mjs")), {
		"/broken": page(route(8, () => import("./user-dBAkAXev.mjs")), {
			mode: "server",
			load: routeLoad(8, () => Promise.reject(/* @__PURE__ */ new Error("the server is down")), "/users/broken"),
			catch: route(9, () => import("./oops-CArRiffx.mjs"))
		}),
		"/:id": page(route(10, () => import("./user-dBAkAXev.mjs")), {
			mode: "server",
			load: routeLoad(10, ({ params }) => user(params.id), "/users/:id")
		})
	}, { load: routeLoad(7, () => users()) }),
	"/teams": layout(route(11, () => import("./teams-Db0-TDe0.mjs")), { "/:id": page(route(12, () => import("./team-a09ZSuva.mjs")), {
		mode: "server",
		load: routeLoad(12, ({ params }) => team(params.id), "/teams/:id")
	}) }, { load: routeLoad(11, void 0) }),
	"*": page(route(13, () => import("./404-ZQEuZSIt.mjs")), {
		load: routeLoad(13, void 0, 0),
		mode: "server"
	})
}));
export { routes_default as default };
