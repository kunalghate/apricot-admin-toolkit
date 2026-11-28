# Install and update

> [!NOTE]
> Apricot Admin Toolkit is a community tool. It is not affiliated with or supported by Bonterra.
> For help, [open an issue](https://github.com/kunalghate/apricot-admin-toolkit/issues) instead of contacting Bonterra support.

The Apricot Admin Toolkit runs on your own computer and opens in your web browser.
You don't need administrator rights, and nothing else needs to be installed first.

- [Install on Windows](#install-on-windows)
- [Install on a Mac](#install-on-a-mac)
- [Start the toolkit](#start-the-toolkit)
- [Connect to Apricot](#connect-to-apricot)
- [Update to a new version](#update-to-a-new-version)
- [Remove the toolkit](#remove-the-toolkit)

## Install on Windows

1. Press the **Windows key**, type **PowerShell**, and open it.
2. Copy this line, paste it into the PowerShell window (right-click pastes), and press **Enter**:

   ```powershell
   irm https://raw.githubusercontent.com/kunalghate/apricot-admin-toolkit/main/install/install.ps1 | iex
   ```

3. Wait for the download to finish (about 4 MB). The toolkit then opens in your browser.

The installer adds **Apricot Admin Toolkit** to your desktop and Start menu.

## Install on a Mac

1. Open **Terminal**: press **⌘ Space**, type **Terminal**, and press **Enter**.
2. Paste this line and press **Enter**:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/kunalghate/apricot-admin-toolkit/main/install/install.sh | sh
   ```

3. Wait for the download to finish (about 4 MB). The toolkit then opens in your browser.

The installer adds **Apricot Admin Toolkit** to the **Applications** folder in your home folder.

## Start the toolkit

1. Open **Apricot Admin Toolkit**:
   - **Windows:** from your desktop or the Start menu.
   - **Mac:** from the Applications folder in your home folder.
2. A small toolkit window opens, and your browser opens at **http://localhost:4317**. You can bookmark it.
3. Keep the toolkit window open while you work and while uploads run. You can minimize it.
4. When you are done, close the toolkit window.

If the browser doesn't open by itself, go to **http://localhost:4317**.

## Connect to Apricot

The first time, the toolkit asks for your Apricot **Client ID** and **Client Secret**.
Ask your Apricot administrator if you don't have them.

The secret is kept in your computer's secure credential store: Windows Credential Manager or the Mac Keychain.

## Update to a new version

1. Close the toolkit window if it's open.
2. Run the same install line again ([Windows](#install-on-windows), [Mac](#install-on-a-mac)).

Your saved connections, file servers and uploads are kept.

- **Which version do I have?** It's shown at the bottom of the toolkit's sidebar.
- **What changed?** See the [release notes](release-notes/).
- **Mac:** after an update, you may be asked once to allow the toolkit to use your saved Apricot secret.
  Select **Always Allow**.

## Remove the toolkit

**Windows**

1. Close the toolkit window.
2. Delete the folder `%LOCALAPPDATA%\Programs\ApricotAdminToolkit`. To find it, paste the path into the File Explorer address bar.
3. Delete the **Apricot Admin Toolkit** shortcuts from your desktop and Start menu.
4. Optional, to also remove your settings and upload history: delete `%LOCALAPPDATA%\ApricotAdminToolkit`.
5. Optional, to also remove saved secrets: open **Credential Manager** › **Windows Credentials** and remove the entries for **Apricot Admin Toolkit**.

**Mac**

1. Close the toolkit window.
2. Delete the hidden folder `.apricot-admin-toolkit` in your home folder. In Finder, press **⌘ Shift .** to show hidden folders.
3. Delete **Apricot Admin Toolkit** from the Applications folder in your home folder.
4. Optional, to also remove your settings and upload history: delete `~/Library/Application Support/Apricot Admin Toolkit`.
5. Optional, to also remove saved secrets: open **Keychain Access**, search for **Apricot Admin Toolkit**, and delete the entries.
