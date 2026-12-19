from django.urls import path

from . import views

urlpatterns = [
    path("offers", views.CatalogueOffresView.as_view(), name="catalogue-offres"),
    path(
        "offers/<int:pk>",
        views.DetailOffreCatalogueView.as_view(),
        name="catalogue-offre-detail",
    ),
    path("company/offers", views.OffresEntrepriseView.as_view(), name="offres-entreprise"),
    path(
        "company/offers/<int:pk>",
        views.OffreEntrepriseView.as_view(),
        name="offre-entreprise",
    ),
    path(
        "company/offers/<int:pk>/publish",
        views.PublierOffreView.as_view(),
        name="offre-publier",
    ),
    path(
        "company/offers/<int:pk>/close",
        views.FermerOffreView.as_view(),
        name="offre-fermer",
    ),
]
