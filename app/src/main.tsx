import { render } from "preact";
import { App } from "./App";
import "./styles.css";
import { applySeason } from "./season";

applySeason();
// Keep the colors right if the app stays open past midnight.
setInterval(() => applySeason(), 60 * 60 * 1000);

render(<App />, document.getElementById("app")!);
