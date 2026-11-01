import { M as u, o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { i as on, n as branch, o as template, t as attr } from "./dist-CORexwuR.mjs";
import { t as form } from "./chunk-DCAOSPS6-A5lPuc5J.mjs";
import { a as navigate } from "./server-DSWaogQ3.mjs";
import { t as Head } from "./chunk-SQMJDA4I-DUXgtKFM.mjs";
import { n as component } from "./resume-DgvqZj0c.mjs";
import "./head-D1kukSvX.mjs";
import { t as applications } from "./applications-BjzJEsm5.mjs";
const _tpl$1 = /*#__PURE__*/ template("<main q-1h60mb><!><h1 q-1h60mb>Apply for a permit</h1><form novalidate class=\"apply\" q-1h60mb><label q-1h60mb>Full name <input autocomplete=\"name\" q-1h60mb></label><!><label q-1h60mb>Email <input autocomplete=\"email\" q-1h60mb></label><!><label q-1h60mb>Age <input q-1h60mb></label><!><label q-1h60mb>Permit<select q-1h60mb><option value=\"\" q-1h60mb>Choose…</option><option value=\"parking\" q-1h60mb>Resident parking</option><option value=\"market\" q-1h60mb>Market stall</option></select></label><!><label q-1h60mb>Previous reference (optional) <input q-1h60mb></label><!><label class=\"check\" q-1h60mb><input q-1h60mb> The details are correct</label><!><button q-1h60mb>Apply</button></form></main>");
const _tpl$2 = /*#__PURE__*/ template("<title q-1h60mb>Apply for a permit</title>");
const _tpl$3 = /*#__PURE__*/ template("<p class=\"error\" data-for=\"name\" q-1h60mb></p>");
const _tpl$4 = /*#__PURE__*/ template("<p class=\"error\" data-for=\"email\" q-1h60mb></p>");
const _tpl$5 = /*#__PURE__*/ template("<p class=\"error\" data-for=\"age\" q-1h60mb></p>");
const _tpl$6 = /*#__PURE__*/ template("<p class=\"error\" data-for=\"permit\" q-1h60mb></p>");
const _tpl$7 = /*#__PURE__*/ template("<p class=\"error\" data-for=\"reference\" q-1h60mb></p>");
const _tpl$8 = /*#__PURE__*/ template("<p class=\"error\" data-for=\"consent\" q-1h60mb></p>");
function Apply() {
	let f = form({
		name: {
			required: true,
			minLength: 2,
			message: {
				valueMissing: "Enter your full name",
				tooShort: "Your name needs at least 2 letters"
			}
		},
		email: {
			type: "email",
			required: true,
			message: {
				valueMissing: "Enter your email address",
				typeMismatch: "Enter an email address like name@example.org"
			}
		},
		age: {
			type: "number",
			min: 18,
			max: 120,
			required: true,
			message: {
				valueMissing: "Enter your age",
				rangeUnderflow: "You must be 18 or over to apply"
			}
		},
		permit: {
			required: true,
			message: "Choose a permit"
		},
		reference: {
			pattern: "[A-Z]{2}[0-9]{4}",
			message: "A reference is 2 capital letters and 4 digits, like AB1234"
		},
		consent: {
			type: "checkbox",
			required: true,
			message: "Confirm that the details are correct"
		}
	});
	const save = async (values) => {
		navigate(await applications.add(values));
	};
	return (() => {
		const _main$1 = _tpl$1();
		const _mark$1 = _main$1.firstChild;
		const _form$1 = _mark$1.nextSibling.nextSibling;
		const _label$1 = _form$1.firstChild;
		const _input$1 = _label$1.firstChild.nextSibling;
		const _mark$2 = _label$1.nextSibling;
		const _label$2 = _mark$2.nextSibling;
		const _input$2 = _label$2.firstChild.nextSibling;
		const _mark$3 = _label$2.nextSibling;
		const _label$3 = _mark$3.nextSibling;
		const _input$3 = _label$3.firstChild.nextSibling;
		const _mark$4 = _label$3.nextSibling;
		const _label$4 = _mark$4.nextSibling;
		const _select$1 = _label$4.firstChild.nextSibling;
		const _mark$5 = _label$4.nextSibling;
		const _label$5 = _mark$5.nextSibling;
		const _input$4 = _label$5.firstChild.nextSibling;
		const _mark$6 = _label$5.nextSibling;
		const _label$6 = _mark$6.nextSibling;
		const _input$5 = _label$6.firstChild;
		const _mark$7 = _label$6.nextSibling;
		const _button$1 = _mark$7.nextSibling;
		insert(_main$1, component(Head, { children: () => _tpl$2() }), _mark$1);
		const _handler$1 = u(f).submit(save);
		on(_form$1, "submit", (e) => _handler$1(e, _form$1));
		u(f).field("name")(_input$1);
		insert(_form$1, branch(() => u(f).errors.name ? 0 : -1, [() => {
			const _p$1 = _tpl$3();
			insert(_p$1, () => u(f).errors.name);
			return _p$1;
		}]), _mark$2);
		u(f).field("email")(_input$2);
		insert(_form$1, branch(() => u(f).errors.email ? 0 : -1, [() => {
			const _p$2 = _tpl$4();
			insert(_p$2, () => u(f).errors.email);
			return _p$2;
		}]), _mark$3);
		u(f).field("age")(_input$3);
		insert(_form$1, branch(() => u(f).errors.age ? 0 : -1, [() => {
			const _p$3 = _tpl$5();
			insert(_p$3, () => u(f).errors.age);
			return _p$3;
		}]), _mark$4);
		u(f).field("permit")(_select$1);
		insert(_form$1, branch(() => u(f).errors.permit ? 0 : -1, [() => {
			const _p$4 = _tpl$6();
			insert(_p$4, () => u(f).errors.permit);
			return _p$4;
		}]), _mark$5);
		u(f).field("reference")(_input$4);
		insert(_form$1, branch(() => u(f).errors.reference ? 0 : -1, [() => {
			const _p$5 = _tpl$7();
			insert(_p$5, () => u(f).errors.reference);
			return _p$5;
		}]), _mark$6);
		u(f).field("consent")(_input$5);
		insert(_form$1, branch(() => u(f).errors.consent ? 0 : -1, [() => {
			const _p$6 = _tpl$8();
			insert(_p$6, () => u(f).errors.consent);
			return _p$6;
		}]), _mark$7);
		attr(_button$1, "disabled", () => u(f).submitting);
		return _main$1;
	})();
}
export { Apply as default };
