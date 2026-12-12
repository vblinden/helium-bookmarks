package routes

import (
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/middleware"
	"go.laravel.com/rate"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"app/handlers/bookmarkchanges"
	"app/handlers/bookmarksync"
	"app/handlers/chains"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Get("/version", version)

	// Registration needs no account, so it's limited per IP address. Joining
	// a device also registers, so the limit leaves room for that.
	route.Post("/chains", chains.Register).
		Middleware(middleware.ThrottlePerHour(20).WithBucket("register").WithLimits(rate.PerDay(50)))

	// Counted per IP before authentication (bad tokens never reach a chain),
	// then per chain, shared by all of its devices.
	route.Middleware(
		middleware.ThrottlePerMinute(300).WithBucket("api-ip"),
		auth.Via(chains.Authenticate),
	).Group(func(route *routing.Router) {
		route.Get("/chain", chains.Show).
			Middleware(middleware.ThrottlePerMinute(60).WithBucket("chain"))
		route.Delete("/chain", chains.Destroy).
			Middleware(middleware.ThrottlePerHour(10).WithBucket("chain-delete"))

		route.Get("/bookmarks/changes", bookmarkchanges.Index).
			Middleware(middleware.ThrottlePerMinute(60).WithBucket("changes"))

		route.Middleware(middleware.ThrottlePerMinute(120).WithBucket("sync").WithLimits(rate.PerDay(20_000))).
			Group(func(route *routing.Router) {
				route.Get("/bookmarks/sync", bookmarksync.Index)
				route.Post("/bookmarks/sync", bookmarksync.Store).Limits(web.Limits{
					// 500 changes of at most 16 KiB ciphertext each, plus JSON.
					Body:   10 << 20,
					Fields: 5_000,
				})
			})
	})
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}
