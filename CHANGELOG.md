# Changelog

## [0.16.0](https://github.com/devhowyalike/mallware-etc/compare/0.15.0...0.16.0) (2027-01-02)


### Features

* **three:** prepare the other years of the current section ([64ff337](https://github.com/devhowyalike/mallware-etc/commit/64ff337fb091e98d056da740de6ace3919126168))

## [0.15.0](https://github.com/devhowyalike/mallware-etc/compare/0.14.1...0.15.0) (2027-01-02)


### Features

* **core:** let assets and features cover several years ([491ca5b](https://github.com/devhowyalike/mallware-etc/commit/491ca5b7a8ed440063eb292fe8fb39a80a6be93f))


### Bug Fixes

* **core:** keep year scopes strict for names, lists and types ([5a3c024](https://github.com/devhowyalike/mallware-etc/commit/5a3c024074d1e66773db270bb7b0c80297cbbde7))

## [0.14.1](https://github.com/devhowyalike/mallware-etc/compare/0.14.0...0.14.1) (2027-01-02)


### Bug Fixes

* **svelte:** let years share a picture in the year picker ([50f6519](https://github.com/devhowyalike/mallware-etc/commit/50f6519400fb1c409788d925d4588273988943cb))

## [0.14.0](https://github.com/devhowyalike/mallware-etc/compare/0.13.0...0.14.0) (2027-01-02)


### Features

* **three:** share closer looks across pointer, keyboard and controller input ([50788d2](https://github.com/devhowyalike/mallware-etc/commit/50788d27a34fb25c9bd6923a5d6d00ef6270252c))

## [0.13.0](https://github.com/devhowyalike/mallware-etc/compare/0.12.0...0.13.0) (2026-12-31)


### Features

* **notifications:** support independently dismissible banner stacks ([b917321](https://github.com/devhowyalike/mallware-etc/commit/b917321afba7dd5d098c76239520f1b47404d4e1))

## [0.12.0](https://github.com/devhowyalike/mallware-etc/compare/0.11.0...0.12.0) (2026-12-31)


### Features

* **scenes:** coordinate scene retention with idle preparation ([0f36a37](https://github.com/devhowyalike/mallware-etc/commit/0f36a373fea862e0aa14c817baa622c6e3379ad8))

## [0.11.0](https://github.com/devhowyalike/mallware-etc/compare/0.10.0...0.11.0) (2026-12-30)


### Features

* **starter:** add shop stories and controller navigation ([66ac529](https://github.com/devhowyalike/mallware-etc/commit/66ac5293956cb5b605ad7a74dda79363ea41822e))
* **starter:** remember year choices and announce palette changes ([e4b5952](https://github.com/devhowyalike/mallware-etc/commit/e4b5952dbaef39a926bc92866491a180cdad71da))
* **starter:** render accessible movement and year controls with Svelte ([e4aee24](https://github.com/devhowyalike/mallware-etc/commit/e4aee243960a2b68dcd44c2cb380e4553eb25d1c))
* **starter:** switch both rooms between 1975 and 1999 ([b3dcd36](https://github.com/devhowyalike/mallware-etc/commit/b3dcd36224777d8ec0aa0a6ddc42748490763437))
* **starter:** update Mallware walkthrough APIs in GET BUSY ([08b7f6f](https://github.com/devhowyalike/mallware-etc/commit/08b7f6f03067fdd6206c5ea177d76b2b701a98fd))
* **walkthrough:** add travel, dialog, audio and rendering controls ([ac30674](https://github.com/devhowyalike/mallware-etc/commit/ac30674fc1634f9e1ac539ceff088bcd602141d3))


### Performance Improvements

* **starter:** cull hidden rooms and trim storefront instances ([3361de1](https://github.com/devhowyalike/mallware-etc/commit/3361de13a42b2b8fbdbe6592420c378101279b94))

## [0.10.0](https://github.com/devhowyalike/mallware-etc/compare/0.9.0...0.10.0) (2026-12-30)


### Features

* **actions:** add contextual prompts and walk-through triggers ([a6c437d](https://github.com/devhowyalike/mallware-etc/commit/a6c437d1f6af806d3fd088f0add67dff5bda05b1))

## [0.9.0](https://github.com/devhowyalike/mallware-etc/compare/0.8.0...0.9.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **notifications:** Clearing the notification panel now preserves dismissals. Call restore() after clear() or after awaiting clearAndFocus(panel) to allow previously shown banners again.

### Features

* **notifications:** persist notification history across visits ([7712c13](https://github.com/devhowyalike/mallware-etc/commit/7712c130bdd56c86d9a016268e01fb2944eb753f))

## [0.8.0](https://github.com/devhowyalike/mallware-etc/compare/0.7.0...0.8.0) (2026-12-30)


### Features

* **notifications:** pause announcements while overlays cover them ([d5161cc](https://github.com/devhowyalike/mallware-etc/commit/d5161ccd29ca88772ebd717ff0975a7bfbaae620))

## [0.7.0](https://github.com/devhowyalike/mallware-etc/compare/0.6.0...0.7.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **notifications:** Replace createHint with createNotifications. promptGrace now extends controller reach independently of banner timing.

### Features

* **notifications:** unify proximity and context notifications ([27cec96](https://github.com/devhowyalike/mallware-etc/commit/27cec96ca2a1258eb4db6fe89cf88fb12a5647d7))


### Bug Fixes

* **notifications:** defer queued offers until acceptance and view updates finish ([6211df0](https://github.com/devhowyalike/mallware-etc/commit/6211df01e1149347d314ae88dd202cdf6b150390))
* **notifications:** limit blocking to the conflicting target ([37c448d](https://github.com/devhowyalike/mallware-etc/commit/37c448dff8f9d2dd458c79cbe563ab0d7cd385c7))
* **svelte:** pause hint timers while dialogs are open ([e1f4f8d](https://github.com/devhowyalike/mallware-etc/commit/e1f4f8d2abb3f0f9685ad5b514b5de0dab479dea))


### Code Refactoring

* **notifications:** enforce source kinds and context variants ([ccc779e](https://github.com/devhowyalike/mallware-etc/commit/ccc779ecf2741e9b165f48c2ecbd130d1cb2c0ab))

## [0.6.0](https://github.com/devhowyalike/mallware-etc/compare/0.5.0...0.6.0) (2026-12-29)


### Features

* **three:** restore full-page viewport alignment after rotation ([cdc7c58](https://github.com/devhowyalike/mallware-etc/commit/cdc7c589fa2d08b7f80a9eae6e7d30b514ed748f))

## [0.5.0](https://github.com/devhowyalike/mallware-etc/compare/0.4.0...0.5.0) (2026-12-29)


### Features

* **input:** report whether a drag is active and when it ended ([2d16cd6](https://github.com/devhowyalike/mallware-etc/commit/2d16cd6a8f0591f85259be50b4cc35b497492f77))

## [0.4.0](https://github.com/devhowyalike/mallware-etc/compare/0.3.0...0.4.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **three:** prepareMeshes and firstViewSteps can yield shadersPending. Apps that advance these iterators must sleep before continuing from it and never drain them in a synchronous loop. Submit callbacks and custom steps can use the exported PreparationStep type. runViewSlice and an idle section preload return false when they only waited for links, so check readiness instead of treating false as completion.

### Bug Fixes

* **three:** wait for shader links without blocking frames ([fb07637](https://github.com/devhowyalike/mallware-etc/commit/fb076375bfbaaa747fd23cc471d083698adcfce7))

## [0.3.0](https://github.com/devhowyalike/mallware-etc/compare/0.2.0...0.3.0) (2026-12-28)


### Features

* **build:** expose GLSL template compaction for Vite ([88d5dde](https://github.com/devhowyalike/mallware-etc/commit/88d5ddef5a39e086173fda04100712d801a37b5d))
* **controls:** share pointer input, joystick and contextual hint behavior ([7cc0b3b](https://github.com/devhowyalike/mallware-etc/commit/7cc0b3b105f202bc2a6f1b85818052bb2de54eab))
* **core:** share scene decoding and promote idle construction on visits ([eb656c6](https://github.com/devhowyalike/mallware-etc/commit/eb656c682052b243ed5ef16f5b575b60c5629582))
* **input:** expose hover cancellation without interrupting drags ([895051b](https://github.com/devhowyalike/mallware-etc/commit/895051bdb958618922cbe51a33897f6ad9e2a231))
* **navigation:** select visible destinations and focus the camera on objects ([98b7b8c](https://github.com/devhowyalike/mallware-etc/commit/98b7b8c8c5ab672f3cc36050411a09f45bda641f))
* **runtime:** share environmental audio loops and frame diagnostics ([b856b27](https://github.com/devhowyalike/mallware-etc/commit/b856b27307456a6fce4ddd89d6470ddbca071a18))
* **runtime:** share GPU preparation and walkthrough sessions ([b4d487f](https://github.com/devhowyalike/mallware-etc/commit/b4d487fafd5de913405854c4a792ee159a0fd741))
* **runtime:** share walkthrough sessions across managed and custom renderers ([48e246e](https://github.com/devhowyalike/mallware-etc/commit/48e246eb57a8348f52538b0393fafc257a697e72))
* **scenes:** share interruptible construction and coordinate layout transitions ([e7ae16d](https://github.com/devhowyalike/mallware-etc/commit/e7ae16db3830bd966f58624c443b73005b3292b5))
* **session:** coordinate frame timing, layout holds and deferred resize ([ed20c18](https://github.com/devhowyalike/mallware-etc/commit/ed20c18183a4160a512c9fff80d59bd747858e4d))
* **session:** prioritize local idle work and refresh approach suggestions ([57ae4be](https://github.com/devhowyalike/mallware-etc/commit/57ae4beccd47b3b6ed63d281bb11ae3095c604c1))
* **stats:** expose renderer diagnostics and an optional Svelte panel ([db65c6a](https://github.com/devhowyalike/mallware-etc/commit/db65c6aa47b737bcac37223283c2d8f0ffa6d9d0))
* **three:** manage KTX2 batches and release decoder workers ([b3b2bdf](https://github.com/devhowyalike/mallware-etc/commit/b3b2bdf5f8bb0606c04538408cad660fb844c659))
* **three:** manage mirror targets and test visibility behind solid faces ([ead158a](https://github.com/devhowyalike/mallware-etc/commit/ead158a7c26ad69f8d082acc3e5eb4c9b7fe8db4))
* **three:** prepare GPU resources and optional mirror passes incrementally ([e036974](https://github.com/devhowyalike/mallware-etc/commit/e03697456f7cbf35f0282deee56461b277a8783f))
* **three:** share construction and camera previews for staged sections ([d0e0c40](https://github.com/devhowyalike/mallware-etc/commit/d0e0c404a641978022906e64dbd1a2736c2543ef))
* **three:** share material and instance batches across render passes ([420d59b](https://github.com/devhowyalike/mallware-etc/commit/420d59bae1810f0d91ceb811b07d40f5e11af204))


### Bug Fixes

* **loading:** renew idle construction after scene disposal ([5b1aca9](https://github.com/devhowyalike/mallware-etc/commit/5b1aca97d1a6d8df738eb2c66cf5283e9f1cfcef))
* **loading:** retry blocked idle fallbacks when a visit joins ([dd4b679](https://github.com/devhowyalike/mallware-etc/commit/dd4b6796e563f886f085e4c7d615e776fe45d41e))
* **preview:** stop a waiting upload when its view is retired ([665a2fd](https://github.com/devhowyalike/mallware-etc/commit/665a2fd30fcc2a248077c20c3cf88d7c0ee56a7f))
* **session:** honor placements started by frame input ([bdf0631](https://github.com/devhowyalike/mallware-etc/commit/bdf06318a57f2e9e005af3cd8f174ed3efbb581d))
* **svelte:** allow multiple hint types to share dismissal state ([e2aaa8c](https://github.com/devhowyalike/mallware-etc/commit/e2aaa8c9b70e73bb390c36c5ad6e42918400992f))


### Performance Improvements

* **input:** coalesce mouse hover checks per frame ([070988c](https://github.com/devhowyalike/mallware-etc/commit/070988c67371c564a6c861c87cb46f15f0dcd514))
* **three:** skip upload slices for resident WebGL textures ([a9295ee](https://github.com/devhowyalike/mallware-etc/commit/a9295eef8a5ca9601af862409f9079a2e11f6236))

## [0.2.0](https://github.com/devhowyalike/mallware-etc/compare/0.1.2...0.2.0) (2026-12-28)


### Features

* **travel:** prepare location and shared floor assets by year ([ae264d8](https://github.com/devhowyalike/mallware-etc/commit/ae264d8f23f25344d027fd0a9d34add641bdbdc5))

## [0.1.2](https://github.com/devhowyalike/mallware-etc/compare/0.1.1...0.1.2) (2026-12-28)


### Bug Fixes

* **package:** repair documentation links in the npm README ([5b641d5](https://github.com/devhowyalike/mallware-etc/commit/5b641d58c154462d83744a9f45d65c80ed30786d))

## [0.1.1](https://github.com/devhowyalike/mallware-etc/compare/0.1.0...0.1.1) (2026-12-28)


### Bug Fixes

* **package:** enable npm publishing for Mallware Etc. ([1b4b7bf](https://github.com/devhowyalike/mallware-etc/commit/1b4b7bfc721869e2141b68f5235793429f59bdb3))

## 0.1.0 (2026-12-28)


### Features

* **package:** ship Mallware Etc. as a versioned 3D mall framework ([f6b20bf](https://github.com/devhowyalike/mallware-etc/commit/f6b20bf2465e639d426127ecf050442a7c042ab4))
