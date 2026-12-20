import { render } from "preact";
import { App } from "./App";
import "./styles.css";
import { applySeason } from "./season";
import { registerOffline } from "./offline";

applySeason();
// Keep the colors right if the app stays open past midnight.
setInterval(() => applySeason(), 60 * 60 * 1000);

// Keep the app on the device so it opens with no internet. Don't reload under an open sermon.
registerOffline(() => /^#\/(edit|pulpit)\//.test(location.hash));

render(<App />, document.getElementById("app")!);
