import { mount } from "./ui/table";

const root = document.querySelector("#app");
if (!root) throw new Error("missing #app");
mount(root);
