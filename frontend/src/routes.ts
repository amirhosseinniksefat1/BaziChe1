import type { PageRoute } from '@azerothjs/kit';

import PublicShell from './components/layout/public-shell.component.azeroth';
import { chunk } from './lib/chunks.ts';
import { firstSection, requireAbility, requireAnonymous, requireSession, requireStaff, signedOutPerson } from './lib/guards.ts';
import { defineMeta } from './lib/route-meta.ts';
import Landing from './pages/landing.page.azeroth';

export const routes: PageRoute[] = [
    {
        path: '/',
        component: PublicShell,
        render: 'static',
        children: [
            { path: '', component: Landing }
        ]
    },
    {
        path: '/sign-in',
        lazy: chunk(() => import('./pages/sign-in.page.azeroth')),
        render: 'client',
        guard: requireAnonymous
    },
    {
        path: '/people/:handle',
        lazy: chunk(() => import('./pages/public-person.page.azeroth')),
        render: 'client',
        guard: signedOutPerson
    },
    {
        path: '/join/:code',
        lazy: chunk(() => import('./pages/join.page.azeroth')),
        render: 'client'
    },
    {
        path: '/admin',
        lazy: chunk(() => import('./components/admin/admin-shell.component.azeroth')),
        render: 'client',
        guard: requireStaff,
        children: [
            { path: '', lazy: chunk(() => import('./pages/admin/overview.page.azeroth')), guard: firstSection },
            { path: 'overview', lazy: chunk(() => import('./pages/admin/overview.page.azeroth')), guard: requireAbility('overview') },
            { path: 'live', lazy: chunk(() => import('./pages/admin/live.page.azeroth')), guard: requireAbility('live') },
            { path: 'people', lazy: chunk(() => import('./pages/admin/people.page.azeroth')), guard: requireAbility('people') },
            { path: 'people/:handle', lazy: chunk(() => import('./pages/admin/person.page.azeroth')), guard: requireAbility('people') },
            { path: 'reports', lazy: chunk(() => import('./pages/admin/reports.page.azeroth')), guard: requireAbility('reports') },
            { path: 'reports/:id', lazy: chunk(() => import('./pages/admin/report.page.azeroth')), guard: requireAbility('reports') },
            { path: 'play', lazy: chunk(() => import('./pages/admin/play.page.azeroth')), guard: requireAbility('play') },
            { path: 'tournaments', lazy: chunk(() => import('./pages/admin/tournaments.page.azeroth')), guard: requireAbility('tournaments') },
            { path: 'tournaments/:code', lazy: chunk(() => import('./pages/admin/tournament.page.azeroth')), guard: requireAbility('tournaments') },
            { path: 'shop', lazy: chunk(() => import('./pages/admin/shop.page.azeroth')), guard: requireAbility('shop') },
            { path: 'invites', lazy: chunk(() => import('./pages/admin/invites.page.azeroth')), guard: requireAbility('invites') },
            { path: 'rewards', lazy: chunk(() => import('./pages/admin/rewards.page.azeroth')), guard: requireAbility('rewards') },
            { path: 'notice', lazy: chunk(() => import('./pages/admin/notice.page.azeroth')), guard: requireAbility('notice') },
            { path: 'seasons', lazy: chunk(() => import('./pages/admin/seasons.page.azeroth')), guard: requireAbility('seasons') },
            { path: 'money', lazy: chunk(() => import('./pages/admin/money.page.azeroth')), guard: requireAbility('money') },
            { path: 'money/checks', lazy: chunk(() => import('./pages/admin/checks.page.azeroth')), guard: requireAbility('money') },
            { path: 'staff', lazy: chunk(() => import('./pages/admin/staff.page.azeroth')), guard: requireAbility('staff') },
            { path: 'log', lazy: chunk(() => import('./pages/admin/log.page.azeroth')), guard: requireAbility('log') },
            { path: '*rest', lazy: chunk(() => import('./pages/admin/missing.page.azeroth')) }
        ]
    },
    {
        path: '/app',
        lazy: chunk(() => import('./components/app/app-shell.component.azeroth')),
        render: 'client',
        guard: requireSession,
        children: [
            { path: '', lazy: chunk(() => import('./pages/app/home.page.azeroth')), meta: defineMeta({ title: 'app.nav.home', tab: 'home' }) },
            { path: 'games', lazy: chunk(() => import('./pages/app/games.page.azeroth')), meta: defineMeta({ title: 'app.nav.games', tab: 'games' }) },
            { path: 'tournaments', lazy: chunk(() => import('./pages/app/tournaments.page.azeroth')), meta: defineMeta({ title: 'app.nav.tournaments', tab: 'tournaments', parent: '/app/games' }) },
            { path: 'tournaments/new', lazy: chunk(() => import('./pages/app/tournament-create.page.azeroth')), meta: defineMeta({ title: 'tournaments.new.title', tab: 'tournaments', parent: '/app/tournaments' }) },
            { path: 'tournaments/:code', lazy: chunk(() => import('./pages/app/tournament.page.azeroth')), meta: defineMeta({ tab: 'tournaments', parent: '/app/tournaments' }) },
            { path: 'watch', lazy: chunk(() => import('./pages/app/watch.page.azeroth')), meta: defineMeta({ title: 'watch.page.title', tab: 'watch', parent: '/app/games' }) },
            { path: 'games/:slug', lazy: chunk(() => import('./pages/app/game.page.azeroth')), meta: defineMeta({ tab: 'games', parent: '/app/games' }) },
            { path: 'games/:slug/create', lazy: chunk(() => import('./pages/app/create-game.page.azeroth')), meta: defineMeta({ title: 'create.title', tab: 'games', parent: '/app/games/:slug' }) },
            { path: 'play/:id', lazy: chunk(() => import('./pages/app/play.page.azeroth')), meta: defineMeta({ tab: 'games', parent: '/app/games', immersive: true }) },
            { path: 'friends', lazy: chunk(() => import('./pages/app/friends.page.azeroth')), meta: defineMeta({ title: 'app.nav.friends', tab: 'friends' }) },
            { path: 'people/:handle', lazy: chunk(() => import('./pages/app/person.page.azeroth')), meta: defineMeta({ tab: 'friends', parent: '/app/friends' }) },
            { path: 'invite', lazy: chunk(() => import('./pages/app/invite.page.azeroth')), meta: defineMeta({ title: 'invite.page.title', tab: 'friends', parent: '/app/friends' }) },
            { path: 'chats', lazy: chunk(() => import('./pages/app/chats.page.azeroth')), meta: defineMeta({ title: 'app.nav.chats', tab: 'chats', messenger: true }) },
            { path: 'chats/:id', lazy: chunk(() => import('./pages/app/chat.page.azeroth')), meta: defineMeta({ tab: 'chats', parent: '/app/chats', immersive: true, messenger: true }) },
            { path: 'channels/:slug', lazy: chunk(() => import('./pages/app/channel.page.azeroth')), meta: defineMeta({ tab: 'chats', parent: '/app/chats' }) },
            { path: 'groups/:id', lazy: chunk(() => import('./pages/app/group.page.azeroth')), meta: defineMeta({ tab: 'friends', parent: '/app/friends' }) },
            { path: 'g/:token', lazy: chunk(() => import('./pages/app/group-link.page.azeroth')), meta: defineMeta({ title: 'groups.linkPageHead', tab: 'friends', parent: '/app/friends' }) },
            { path: 'leaderboard', lazy: chunk(() => import('./pages/app/leaderboard.page.azeroth')), meta: defineMeta({ title: 'app.nav.leaderboard', tab: 'leaderboard' }) },
            { path: 'discover', lazy: chunk(() => import('./pages/app/discover.page.azeroth')), meta: defineMeta({ title: 'app.nav.discover', tab: 'discover' }) },
            { path: 'shop', lazy: chunk(() => import('./pages/app/shop.page.azeroth')), meta: defineMeta({ title: 'shop.title', tab: 'shop' }) },
            { path: 'rewards', lazy: chunk(() => import('./pages/app/rewards.page.azeroth')), meta: defineMeta({ title: 'app.nav.rewards', tab: 'rewards' }) },
            { path: 'shop/collection', lazy: chunk(() => import('./pages/app/collection.page.azeroth')), meta: defineMeta({ title: 'shop.collection.title', tab: 'shop', parent: '/app/shop' }) },
            { path: 'shop/lab', lazy: chunk(() => import('./pages/app/lab.page.azeroth')), meta: defineMeta({ title: 'shop.lab.title', tab: 'shop', parent: '/app/shop' }) },
            { path: 'search', lazy: chunk(() => import('./pages/app/search.page.azeroth')), meta: defineMeta({ title: 'app.nav.search', tab: 'search' }) },
            { path: 'notifications', lazy: chunk(() => import('./pages/app/notifications.page.azeroth')), meta: defineMeta({ title: 'app.nav.notifications', tab: 'notifications', parent: '/app' }) },
            { path: 'casino/*game', lazy: chunk(() => import('./pages/app/casino.page.azeroth')), meta: defineMeta({ title: 'casino.title', tab: 'games', parent: '/app/games' }) },
            { path: 'wallet', lazy: chunk(() => import('./pages/app/wallet.page.azeroth')), meta: defineMeta({ title: 'app.nav.wallet', tab: 'wallet' }) },
            { path: 'me', lazy: chunk(() => import('./pages/app/me.page.azeroth')), meta: defineMeta({ title: 'app.nav.profile', tab: 'me' }) },
            { path: 'me/nfts', lazy: chunk(() => import('./pages/app/nfts.page.azeroth')), meta: defineMeta({ title: 'nfts.title', tab: 'me', parent: '/app/me' }) },
            { path: 'me/wallet', lazy: chunk(() => import('./pages/app/wallet.page.azeroth')), meta: defineMeta({ title: 'app.nav.wallet', tab: 'wallet', parent: '/app/wallet' }) },
            { path: 'me/wallet/check/:id', lazy: chunk(() => import('./pages/app/check.page.azeroth')), meta: defineMeta({ title: 'fair.title', tab: 'me', parent: '/app/wallet' }) },
            { path: 'me/settings', lazy: chunk(() => import('./pages/app/settings.page.azeroth')), meta: defineMeta({ title: 'app.nav.settings', tab: 'settings', parent: '/app/me' }) },
            { path: 'me/devices', lazy: chunk(() => import('./pages/app/devices.page.azeroth')), meta: defineMeta({ title: 'devices.title', tab: 'settings', parent: '/app/me/settings' }) },
            { path: '*rest', lazy: chunk(() => import('./pages/app/missing.page.azeroth')), meta: defineMeta({ title: 'page.missing.title' }) }
        ]
    }
];
